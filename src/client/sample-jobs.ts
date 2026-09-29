export type SampleJob = {
  id: string;
  title: string;
  city: string;
  region: string;
  longitude: number;
  latitude: number;
  note: string;
};

// Demonstration coordinates are approximate city centers, not verified workplaces.
export const sampleJobs: readonly SampleJob[] = [
  { id: "paris", title: "Product designer", city: "Paris", region: "Ile-de-France",
    longitude: 2.3522, latitude: 48.8566, note: "Design a clearer public-service journey." },
  { id: "lille", title: "Data analyst", city: "Lille", region: "Hauts-de-France",
    longitude: 3.0573, latitude: 50.6292, note: "Explore regional mobility data." },
  { id: "lyon", title: "Frontend developer", city: "Lyon", region: "Auvergne-Rhone-Alpes",
    longitude: 4.8357, latitude: 45.764, note: "Build approachable civic tools." },
  { id: "bordeaux", title: "Project coordinator", city: "Bordeaux", region: "Nouvelle-Aquitaine",
    longitude: -0.5792, latitude: 44.8378, note: "Bring local teams together." },
  { id: "marseille", title: "GIS specialist", city: "Marseille", region: "Provence-Alpes-Cote d'Azur",
    longitude: 5.3698, latitude: 43.2965, note: "Turn place data into useful maps." },
];
