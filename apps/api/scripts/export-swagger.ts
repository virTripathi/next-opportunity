import { NestFactory } from '@nestjs/core';
import { AppModule } from '../src/app.module';
import { createSwaggerDocument } from '../src/config/swagger.config';
import * as fs from 'fs';
import * as path from 'path';

async function exportSwagger() {
  const app = await NestFactory.create(AppModule, {
    logger: false,
  });

  const document = createSwaggerDocument(app);

  const docsDir = path.resolve(__dirname, '../docs');
  if (!fs.existsSync(docsDir)) {
    fs.mkdirSync(docsDir, { recursive: true });
  }

  const docsOutputPath = path.join(docsDir, 'swagger.json');
  fs.writeFileSync(docsOutputPath, JSON.stringify(document, null, 2), 'utf-8');

  const rootOutputPath = path.resolve(__dirname, '../swagger.json');
  fs.writeFileSync(rootOutputPath, JSON.stringify(document, null, 2), 'utf-8');

  console.log('✅ Swagger OpenAPI specification successfully exported:');
  console.log(`   - ${docsOutputPath}`);
  console.log(`   - ${rootOutputPath}`);

  await app.close();
  process.exit(0);
}

exportSwagger().catch((err) => {
  console.error('❌ Failed to export Swagger document:', err);
  process.exit(1);
});
