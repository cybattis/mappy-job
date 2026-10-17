import React from "react";

export const AboutData: React.FC = () => (
  <main className="app-shell catalog-shell owner-data">
    <h1>About the data</h1>
    <p>
      This private catalog shows Source reports of available jobs. A recent
      observation or working link does not prove a role is still open or endorse
      an employer. Sources may require sign-in. Check the Source before
      applying.
    </p>
    <h2>Sources and licenses</h2>
    <p>
      France Travail supplies approved job listings, sometimes from an upstream
      publisher. Each detail identifies that publisher when supplied.{" "}
      <a
        href="https://francetravail.io/api-peio/v2/pages/page?slug=produits-partages/documentation/conditions-dutilisation-api/licence-offres-emploi"
        target="_blank"
        rel="noopener noreferrer"
      >
        France Travail job listing license
      </a>
      .
    </p>
    <p>
      La bonne alternance is shown only when its approved Source import is
      configured and current.{" "}
      <a
        href="https://api.apprentissage.beta.gouv.fr/fr/cgu"
        target="_blank"
        rel="noopener noreferrer"
      >
        La bonne alternance API terms
      </a>
      . Source logos identify providers, not employers or endorsements. No open
      license for their trademarks is implied.
    </p>
    <h2>Ranking and grouping</h2>
    <p>
      Search uses your words, explicit filters and chosen sort. Each card
      explains its ranking. Grouped listings retain separate Source facts and
      application links. A similar title or employer name does not establish
      employer identity; possible duplicates require a reasoned owner decision.
    </p>
    <h2>Transformations and location</h2>
    <p>
      Dates are normalized to UTC while original date and timezone evidence
      remain in detail. Missing, explicitly unspecified and failed values remain
      distinct. Contract and occupation codes use versioned mappings. Location
      Precision distinguishes an address, commune center, broad area, remote
      work and unknown location. An approximate marker is not an exact
      workplace. Sources can disagree.
    </p>
    <h2>Freshness and retention</h2>
    <p>
      France Travail observations expire after 24 hours. Collection currently
      covers yesterday in Europe/Paris; incomplete imports disclose their
      coverage and cannot withdraw missing listings. La bonne alternance
      requires a current export within 36 hours. Application-link evidence
      expires after 24 hours independently of Source freshness. Withdrawals
      remove the public body, contact details and search projection immediately;
      minimal tombstones last 90 days. Failed-run metadata lasts 24 hours.
      Backup and log retention are described in the local operations runbook.
    </p>
    <h2>Private owner choices</h2>
    <p>
      Hide listing and Correct locally affect this private catalog only. They
      never send a correction or report to a Source and do not establish public
      facts. Original Source values remain visible in details. Local choices
      survive synchronization and can be reversed from Local changes.
      Opportunity suppression and manual duplicate decisions have separate
      scopes.
    </p>
  </main>
);
