// Leaflet ships without TypeScript types, and @types/leaflet is not installed.
// This lets `astro check` accept the import in BoundingBoxConverter.tsx.
declare module "leaflet";
