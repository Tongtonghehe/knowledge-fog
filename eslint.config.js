import ts from "typescript-eslint";

// Enforce the public entry points even on type imports. Local implementation files stay private.
const systems = ["external", "store", "knowledge", "record", "taxonomy", "map", "rewards"];
const all = [...systems, "types", "config", "term-search", "app", "server", "cli"];
const base = ["types", "config"];
const domain = [...base, "store", "knowledge", "taxonomy"];
const allowed = {
  external: base,
  store: base,
  knowledge: [...base, "external"],
  taxonomy: [...base, "external", "knowledge", "store"],
  record: domain,
  map: domain,
  rewards: ["types", "taxonomy"],
  app: [...systems, ...base, "term-search"],
  server: ["types", "app"],
  cli: ["types", "app", "server"],
  types: [],
  "term-search": [],
  config: [],
};

function rules(name, internal = []) {
  const targets = all.filter((x) => x !== name && !allowed[name]?.includes(x));
  const entry = systems.filter((x) => x !== name);
  const patterns = [
    {
      regex: `^(?:\\.\\.?/)+(?:src/)?(?:${targets.join("|")})(?:/|\\.ts$|$)`,
      message: "该依赖跨越了模块边界，请在 app.ts 组合。",
    },
    {
      regex: `^(?:\\.\\.?/)+(?:src/)?(?:${entry.join("|")})/(?!index\\.ts$)`,
      message: "只从模块的 index.ts 引用。",
    },
    { regex: "^(?:\\.\\.?/)+(?:web|plugins)/", message: "后端不依赖界面或插件。" },
    ...internal,
  ];
  return { "no-restricted-imports": ["error", { patterns }] };
}

const libraries = [
  { regex: "^(?:ai$|@ai-sdk/)", message: "模型供应商仅在 ai-sdk.ts 引用。" },
  { regex: "^(?:node:)?sqlite$", message: "仅 SQLite 实现可以访问数据库驱动。" },
  { regex: "^maplibre-gl(?:/|$)", message: "仅地图渲染器实现可引用 MapLibre。" },
];

export default ts.config(
  {
    ignores: [
      "node_modules/**",
      "**/dist/**",
      "demo/**",
      "legacy/**",
      "research/**",
      "output/**",
      ".cache/**",
      ".playwright-cli/**",
    ],
  },
  ...ts.configs.recommended,
  { rules: { "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }] } },
  ...Object.keys(allowed).map((name) => ({
    files: [systems.includes(name) ? `src/${name}/**/*.ts` : `src/${name}.ts`],
    rules: rules(name, libraries),
  })),
  { files: ["src/record/recognize/ai-sdk.ts"], rules: rules("record", libraries.slice(1)) },
  { files: ["src/store/sqlite.ts"], rules: rules("store", [libraries[0], libraries[2]]) },
  ...["web/src/**/*.{tsx,ts}", "web/src/renderer/maplibre.ts", "plugins/**/*.{ts,mjs}"].map((path, i) => ({
    files: [path],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            ...libraries.slice(0, i === 1 ? 2 : 3),
            { regex: i === 2 ? "^(?:\\.\\.?/)+(?:src|web)/" : "^(?:\\.\\.?/)+src/(?!types\\.ts$)" },
            ...(i === 0
              ? [
                  { regex: "^\\.\\/renderer\\/(?!index\\.ts$)" },
                  { regex: "^(?:\\.\\.?/)+src/types\\.ts$", allowTypeImports: true },
                ]
              : []),
          ],
        },
      ],
    },
  })),
);
