import { draftLinkWarnings } from './scripts/draft-link-warnings.mjs';
import { defineConfig } from 'astro/config';
import { unified } from '@astrojs/markdown-remark';
import starlight from '@astrojs/starlight';
import starlightFullViewMode from 'starlight-fullview-mode';
import starlightLinksValidator from 'starlight-links-validator';
import react from '@astrojs/react';
import starlightImageZoom from 'starlight-image-zoom';
import icon from 'astro-icon';
import { NAV_GROUPS, type NavSidebarAutogenerate, type NavSidebarEntry, type NavSidebarGroupItem, type NavSidebarLink } from './navigation.config';
import type { StarlightUserConfig } from '@astrojs/starlight/types';
import reverseDateSidebar from './src/plugins/reverseDateSidebar';
import removeTocOverview from './src/plugins/removeTocOverview';
import remarkAccessibleTaskLists from './src/plugins/remarkAccessibleTaskLists';
import remarkCenterLayoutImages from './src/plugins/remarkCenterLayoutImages';
import remarkFormattedImages from './src/plugins/remarkFormattedImages';
import remarkSafeComponentLinks from './src/plugins/remarkSafeComponentLinks';
import remarkCitationList from './src/plugins/remarkCitationList';
import remarkHighlightSections from './src/plugins/remarkHighlightSections';

type SidebarItem = NonNullable<StarlightUserConfig['sidebar']>[number];

const mapAutogenerateEntry = (entry: NavSidebarAutogenerate): SidebarItem => ({
  label: entry.label,
  collapsed: entry.collapsed ?? true,
  items: [{
    autogenerate: {
      directory: entry.directory,
      // Preserve the inherited subgroup collapse state from Starlight <0.39.
      collapsed: entry.collapsed ?? true,
    },
  }],
});

const mapLinkEntry = (entry: NavSidebarLink): SidebarItem => ({
  label: entry.label,
  link: entry.link,
});

const mapGroupItem = (item: NavSidebarGroupItem): SidebarItem => {
  switch (item.kind) {
    case 'autogenerate':
      return mapAutogenerateEntry(item);
    case 'link':
      return mapLinkEntry(item);
  }
};

const mapSidebarEntry = (entry: NavSidebarEntry): SidebarItem => {
  switch (entry.kind) {
    case 'autogenerate':
      return mapAutogenerateEntry(entry);
    case 'group':
      return {
        label: entry.label,
        collapsed: entry.collapsed ?? true,
        items: Array.from(entry.items, mapGroupItem),
      };
    case 'link':
      return mapLinkEntry(entry);
  }
};

const starlightSidebar: StarlightUserConfig['sidebar'] = NAV_GROUPS.flatMap((group) =>
  group.sidebar.map(mapSidebarEntry),
);

export default defineConfig({
  site: 'https://gin.btaa.org',
  compressHTML: true,
  markdown: {
    processor: unified({
      remarkPlugins: [remarkHighlightSections, remarkAccessibleTaskLists, remarkFormattedImages, remarkCenterLayoutImages, remarkSafeComponentLinks, remarkCitationList],
    }),
  },
  redirects: {
    '/admin/': 'https://gin-editor.netlify.app/',
    '/citation/': '/guides/citation/',
    '/guides/data-cite/': '/guides/citation/',
    '/mapgallery/': '/conference/map-gallery/',
    '/policies/collection-development/': '/library/collection-development/',
    '/policies/harmful-language/': '/library/harmful-language/',
    '/projects/geoportal/': '/projects/technology/',
    '/tools/data-citation/': '/guides/citation/',
    '/updates/': '/blog/',
  },
  integrations: [
    starlight({
      routeMiddleware: './src/middleware/conferenceSidebar.ts',
      title: 'BTAA-GIN',
      favicon: 'favicon.ico',
      logo: {
        src: '/src/assets/images/btaa-gin-logo.svg',
        alt: 'BTAA-GIN Logo',
        replacesTitle: true,
      },
       head: [
        { tag: 'meta', attrs: { property: 'og:site_name', content: 'BTAA-GIN' } },
        { tag: 'meta', attrs: { property: 'og:type', content: 'website' } },
        { tag: 'meta', attrs: { name: 'twitter:card', content: 'summary_large_image' } },
        { tag: 'meta', attrs: { property: 'og:image', content: 'https://gin.btaa.org/assets/og/default.png' } },
        { tag: 'meta', attrs: { name: 'twitter:image', content: 'https://gin.btaa.org/assets/og/default.png' } },
      ],
      social: [
        { icon: 'email', label: 'Contact', href: 'https://geo.btaa.org/feedback' },
        { icon: 'github', label: 'GitHub', href: 'https://github.com/geobtaa' },
      ],
      customCss: ['./src/styles/global.css', './src/styles/tables.css'],
      components: {
        Header: './src/components/Header.astro',
        Sidebar: './src/components/SidebarWithFilters.astro',
        PageTitle: './src/components/PageTitleWithMeta.astro',
        Pagination: './src/components/NewsPagination.astro',
      },
      plugins: [
        starlightImageZoom(),
        starlightFullViewMode({leftSidebarEnabled: false} ),
        starlightLinksValidator({ exclude: await draftLinkWarnings({ groups: NAV_GROUPS }) }),
        reverseDateSidebar(),
        removeTocOverview(),
        // starlightTocOverviewCustomizer({overviewTitle: "Back to top",})
      ],
      sidebar: starlightSidebar,
    }),
    react(),
    icon(),
  ],
});
