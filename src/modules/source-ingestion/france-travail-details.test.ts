import { prepareObservation } from "./prepare-observation.js";
import { franceTravailPolicy } from "./france-travail-policy.js";
import { describe, expect, it } from 'vitest';
import { franceTravailObservation } from './france-travail-adapter.js';
import { mapFranceTravailDetails } from './france-travail-details.js';

describe('France Travail approved detail mapping', () => {
  it.each(['75056','2A004','97101','97209','97302','97411','97608'])('includes French commune %s', commune => {
    expect(mapFranceTravailDetails({lieuTravail:{commune}})).toMatchObject({territory:'france',territoryEvidence:'commune'});
  });
  it.each(['97501','97701','97801','98401','98601','98701','98801'])('excludes COM commune %s', commune => {
    expect(mapFranceTravailDetails({lieuTravail:{commune}}).territory).toBe('outside-france');
  });
  it('fails closed on conflicting territory evidence', () => {
    expect(mapFranceTravailDetails({lieuTravail:{commune:'75056',codePostal:'98701'}})).toMatchObject({territory:'unknown',territoryEvidence:'conflicting'});
  });
  it('maps functional detail fields and omits raw contact and logo', () => {
    const details = mapFranceTravailDetails({typeContratLibelle:'CDI', salaire:{libelle:'salary'}, formations:[{domaineLibelle:'Training'}], langues:[{libelle:'French'}], permis:[{libelle:'B'}], competences:[{libelle:'Skill'}], dureeTravailLibelle:'35 hours', accessibleTH:true, contact:{telephone:'PRIVATE'}, entreprise:{logo:'https://external.test/logo'}, unknown:'UNKNOWN'});
    expect(details.sections.map(section => section.key)).toEqual(expect.arrayContaining(['contract','salary','training','languages','licences','skills','working-time','accessibility']));
    expect(JSON.stringify(details)).not.toContain('PRIVATE');
    expect(JSON.stringify(details)).not.toContain('external.test');
    expect(JSON.stringify(details)).not.toContain('UNKNOWN');
  });
  it.each(['courriel','urlPostulation'])('keeps source-supplied official gateway from %s', field => {
    const url = 'https://candidat.francetravail.fr/offres/recherche/detail/ABC';
    const observation = franceTravailObservation({id:'ABC',intitule:'Job',contact:{[field]:url},origineOffre:{urlOrigine:url},lieuTravail:{commune:'75056',latitude:48,longitude:2}});
    expect(observation).toMatchObject({kind:'listing',values:{originalUrl:url,applicationUrls:[url],location:{precision:'commune'}}});
  });
  it.each([undefined, {courriel:'recruiter@example.test'}, {urlPostulation:'https://external.test/apply'}])('uses the supplied official origin gateway when contact has no permitted link: %j', contact => {
    const url = 'https://candidat.francetravail.fr/offres/recherche/detail/ABC';
    const observation = franceTravailObservation({id:'ABC',intitule:'Job',contact,
      origineOffre:{urlOrigine:url},lieuTravail:{commune:'75056'}});
    expect(observation).toMatchObject({kind:'listing',values:{originalUrl:url,applicationUrls:[url]}});
    expect(prepareObservation(observation,franceTravailPolicy)).toMatchObject({kind:'listing',safety:{status:'pending-active-checks'}});
  });
  it.each([
    'https://partner.example/offers/ABC',
    'https://candidat.francetravail.fr/offres/recherche/detail/OTHER',
    'https://candidat.francetravail.fr/offres/recherche/detail/ABC?token=PRIVATE',
  ])('rejects an unapproved origin gateway %s', urlOrigine => {
    expect(franceTravailObservation({id:'ABC',intitule:'Job',origineOffre:{urlOrigine}}))
      .toMatchObject({kind:'listing',values:{originalUrl:null,applicationUrls:[]}});
  });
  it('preserves multiline description and discloses core URL redaction', () => {
    const description = "First line\nSecond line\r\n\tIndented https://external.test/apply?token=PRIVATE";
    const observation = franceTravailObservation({id:'ABC',intitule:'Job',description,lieuTravail:{commune:'75056'}});
    expect(observation).toMatchObject({kind:'listing',values:{description}});
    const prepared = prepareObservation(observation,franceTravailPolicy);
    expect(prepared.kind).toBe('listing');
    if (prepared.kind !== 'listing') throw new Error('EXPECTED_LISTING');
    expect(prepared.originals.description).toContain('First line\nSecond line\r\n\tIndented');
    expect(prepared.originals.description).not.toContain('PRIVATE');
    expect(prepared.normalization.description).toMatchObject({transformation:'unsafe-url-redacted'});
  });
  it('never invents gateway or accepts unrelated URL', () => {
    const observation = franceTravailObservation({id:'ABC',intitule:'Job',contact:{courriel:'https://external.test/',urlPostulation:'https://candidat.francetravail.fr/offres/recherche/detail/OTHER'}});
    expect(observation).toMatchObject({kind:'listing',values:{originalUrl:null,applicationUrls:[]}});
  });
});
