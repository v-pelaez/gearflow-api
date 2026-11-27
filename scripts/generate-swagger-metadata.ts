import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PluginMetadataGenerator } from '@nestjs/cli/lib/compiler/plugins/plugin-metadata-generator';
import { ReadonlyVisitor } from '@nestjs/swagger/plugin';

const outputDir = 'src';
const outputFile = join(process.cwd(), outputDir, 'metadata.ts');

// The generator type-checks the whole project, and src/swagger.ts imports the file it is about to write.
// Because metadata.ts is git-ignored, a fresh clone (CI, Docker) would fail before generating anything.
if (!existsSync(outputFile)) {
  writeFileSync(outputFile, 'export default async () => ({});\n');
}

// The Swagger plugin is a tsc transformer, so it never runs under Vitest + SWC. Generating its output
// as src/metadata.ts lets build, tests and production load the same data (see SwaggerModule.loadPluginMetadata).
new PluginMetadataGenerator().generate({
  visitors: [
    new ReadonlyVisitor({
      introspectComments: true,
      classValidatorShim: true,
      pathToSource: `${process.cwd()}/src`,
    }),
  ],
  outputDir,
  tsconfigPath: 'tsconfig.build.json',
});
