import { readFileSync } from "node:fs";
import taskLists from "markdown-it-task-lists";
import { defineConfig } from "vitepress";

interface ReferenceSection {
  title: string;
  items: Array<{ text: string; link: string }>;
}

const reference = JSON.parse(
  readFileSync(new URL("./reference-manifest.json", import.meta.url), "utf8"),
) as Record<string, ReferenceSection>;

const referenceSections = Object.values(reference).map((section) => ({
  text: section.title,
  items: section.items,
}));

export default defineConfig({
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
    nav: [
      { text: "Tutorial", link: "/tutorial/" },
      { text: "Guide", link: "/guide/" },
      { text: "API reference", link: "/reference/" },
    ],
    sidebar: {
      "/tutorial/": [
        {
          text: "Tutorial",
          items: [
            { text: "Overview", link: "/tutorial/" },
            { text: "1. Set up a project", link: "/tutorial/01-setup" },
            { text: "2. Describe levels with text", link: "/tutorial/02-levels" },
            { text: "3. Build the initial state", link: "/tutorial/03-initial-state" },
            { text: "4. Move the player", link: "/tutorial/04-move-player" },
            { text: "5. Push boxes and reject moves", link: "/tutorial/05-push-boxes" },
            {
              text: "6. Detect completion and test history",
              link: "/tutorial/06-solved-and-history",
            },
            { text: "7. Put the board on screen", link: "/tutorial/07-playable-board" },
            { text: "8. Draw entities with views", link: "/tutorial/08-entity-views" },
            { text: "9. Update a HUD with hooks", link: "/tutorial/09-hooks-and-hud" },
            { text: "10. Add a custom animation", link: "/tutorial/10-custom-animation" },
            { text: "11. Edit levels in the workbench", link: "/tutorial/11-workbench" },
            { text: "12. Next steps and exercises", link: "/tutorial/12-next-steps" },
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
        {
          text: "API reference",
          items: [{ text: "Overview", link: "/reference/" }],
        },
        ...referenceSections,
      ],
    },
    search: {
      provider: "local",
    },
    outline: {
      level: [2, 3],
    },
  },
});
