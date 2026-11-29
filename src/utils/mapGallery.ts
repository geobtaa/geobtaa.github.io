import { promises as fs } from 'fs';
import path from 'path';
import Papa from 'papaparse';

export interface GalleryMap {
  year: string;
  title: string;
  name: string;
  institution: string;
  other_authors?: string;
  abstract: string;
  link: string;
  image: string;
  kind: string;
  publish_status?: string;
  publication_status?: string;
}

const GALLERY_FIELDS: (keyof GalleryMap)[] = [
  'year', 'title', 'name', 'institution', 'other_authors', 'abstract', 'link', 'image', 'kind', 'publish_status', 'publication_status',
];

const csvPath = path.join(process.cwd(), 'src/content/docs/conference/map-gallery/submissions.csv');

export async function loadGalleryMaps(): Promise<GalleryMap[]> {
  const csvFile = await fs.readFile(csvPath, 'utf-8');
  const parseResult = Papa.parse(csvFile, {
    header: true,
    skipEmptyLines: true,
  });

  // Only pass on the columns the gallery displays. The page and preview.json
  // are public, so extra columns from a form export (such as email) stay out.
  return (parseResult.data as Record<string, string>[]).map((row) => {
    const map: Partial<GalleryMap> = {};
    for (const field of GALLERY_FIELDS) if (row[field] !== undefined) map[field] = row[field];
    return map as GalleryMap;
  });
}

export function isPublished(map: GalleryMap): boolean {
  const status = (map.publication_status ?? map.publish_status ?? 'published').trim().toLowerCase();
  return status === 'published';
}
