import { build } from 'esbuild';
await build({
  entryPoints: {
    server: 'server/index.ts',
    migrate: 'scripts/migrate.ts',
    'create-account': 'scripts/create-account.ts',
    cleanup: 'scripts/cleanup.ts',
  },
  outdir: 'dist',
  outExtension: { '.js': '.mjs' },
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  packages: 'external',
  sourcemap: true,
});

// Keep the frameworkless Vercel function as one JavaScript entrypoint.
// Commit the generated file so Vercel can discover it before the build starts.
await build({
  entryPoints: ['server/vercel-entry.ts'],
  outfile: 'api/index.mjs',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  packages: 'external',
});
