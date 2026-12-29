import { readFileSync } from "node:fs";
import taskLists from "markdown-it-task-lists";
import { defineConfig } from "vitepress";

interface ReferenceItem {
  text: string;
  link?: string;
  collapsed?: boolean;
  items?: ReferenceItem[];
  pages?: Array<{ link: string; members: ReferenceItem[] }>;
}

interface ReferenceSection {
  title: string;
  items: ReferenceItem[];
}

const reference = JSON.parse(
  readFileSync(new URL("./reference-manifest.json", import.meta.url), "utf8"),
) as Record<string, ReferenceSection>;

const referenceSections = Object.values(reference).map((section) => ({
  text: section.title,
  items: section.items,
}));

function moduleSidebar(module: ReferenceItem, activePath?: string) {
  const page = module.pages?.find((item) => item.link === activePath);
  const groups = module.items ?? [];
  return [
    { text: "API reference", items: [{ text: "Overview", link: "/reference/" }] },
    {
      text: module.text,
      link: module.link,
      items: page
        ? groups.map((group) => ({
            ...group,
            items: group.items?.map((item) =>
              item.link === page.link ? { ...item, items: page.members } : item,
            ),
          }))
        : groups,
    },
  ];
}

const referenceModuleSidebars = Object.fromEntries(
  Object.values(reference)
    .flatMap((section) => section.items)
    .map((module) => [module.link, moduleSidebar(module)]),
);

export default defineConfig({
  appearance: true,
  title: "Rigidity",
  description: "A framework for grid-based, turn-based puzzle games built on PixiJS and GSAP.",
  base: process.env.DOCS_BASE ?? "/",
  cleanUrls: true,
  lastUpdated: false,
  markdown: {
    config(md) {
      md.use(taskLists, { enabled: false });
    },
  },
  themeConfig: {
    docFooter: { prev: false, next: false },
    nav: [
      { text: "Tutorial", link: "/tutorial/" },
      { text: "Advanced tour", link: "/advanced-tour/" },
      { text: "Guide", link: "/guide/" },
      { text: "API reference", link: "/reference/" },
    ],
    sidebar: {
      "/tutorial/": [
        {
          text: "Tutorial",
          items: [
            { text: "Overview", link: "/tutorial/" },
            { text: "1. Create a Vite project", link: "/tutorial/01-setup" },
            { text: "2. Turn a map into state", link: "/tutorial/02-state" },
            { text: "3. Move the player", link: "/tutorial/03-rules" },
            { text: "4. Push boxes", link: "/tutorial/04-push-boxes" },
            { text: "5. Win when every box reaches a goal", link: "/tutorial/05-solved" },
            { text: "6. Put the board on screen", link: "/tutorial/06-play" },
            { text: "7. Give a box a real visual", link: "/tutorial/07-visuals" },
            { text: "8. Update the HUD with hooks", link: "/tutorial/08-hooks" },
            { text: "9. Add a bump animation", link: "/tutorial/09-animator" },
            { text: "10. Edit levels in the browser", link: "/tutorial/10-workbench" },
            { text: "11. Next experiments", link: "/tutorial/11-next-steps" },
          ],
        },
      ],
      "/advanced-tour/": [
        {
          text: "Advanced tour",
          items: [
            { text: "Overview", link: "/advanced-tour/" },
            { text: "1. Start the advanced example", link: "/advanced-tour/01-run" },
            { text: "2. Give every level its own state", link: "/advanced-tour/02-levels" },
            { text: "3. Portals, global undo, and local reset", link: "/advanced-tour/03-portals" },
            {
              text: "4. Draw a colored board with a custom layer",
              link: "/advanced-tour/04-board",
            },
            {
              text: "5. Let the background follow the player",
              link: "/advanced-tour/05-background",
            },
            { text: "6. Assemble the presentation and page", link: "/advanced-tour/06-assembly" },
            { text: "7. Where to take it further", link: "/advanced-tour/07-next" },
          ],
        },
      ],
      "/guide/": [
        {
          text: "Guide",
          items: [
            { text: "Overview", link: "/guide/" },
            { text: "1. How a game runs a turn", link: "/guide/01-execution-model" },
            { text: "2. Rules, state, and entities", link: "/guide/02-rules-and-state" },
            { text: "3. Levels and text formats", link: "/guide/03-level-formats" },
            {
              text: "4. Sessions, transitions, and history",
              link: "/guide/04-sessions-and-history",
            },
            { text: "5. Deltas in depth", link: "/guide/05-deltas" },
            {
              text: "6. Presentation, projection, and layers",
              link: "/guide/06-presentation-and-theme",
            },
            { text: "7. Entity visuals and bindings", link: "/guide/07-entity-views" },
            {
              text: "8. Layers and shared context",
              link: "/guide/08-overlays-and-layers",
            },
            { text: "9. The default animator", link: "/guide/09-animation" },
            { text: "10. Custom animation and motions", link: "/guide/10-custom-animation" },
            { text: "11. Runtime and input", link: "/guide/11-runtime-and-input" },
            { text: "12. Hooks and presentation lifecycle", link: "/guide/12-hooks" },
            { text: "13. Level workbench", link: "/guide/13-workbench" },
            { text: "14. Integration and deployment", link: "/guide/14-integration" },
            { text: "15. Boundaries and design decisions", link: "/guide/15-boundaries" },
          ],
        },
      ],
      "/reference/": [
        { text: "API reference", items: [{ text: "Overview", link: "/reference/" }] },
        ...referenceSections.map((section) => ({
          text: section.text,
          items: section.items.map(({ text, link }) => ({ text, link })),
        })),
      ],
      ...Object.fromEntries(
        Object.values(reference)
          .flatMap((section) => section.items)
          .flatMap((module) => [
            [module.link, moduleSidebar(module)],
            ...(module.pages ?? []).map((page) => [page.link, moduleSidebar(module, page.link)]),
          ]),
      ),
    },
    search: {
      provider: "local",
    },
    outline: {
      level: [2, 3],
    },
  },
});
