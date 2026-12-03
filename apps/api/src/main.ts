import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { configureHttpApplication } from './configure-http-application';
import { API_LISTEN_HOST, readApiPort } from './http-server-policy';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  configureHttpApplication(app);
  await app.listen(readApiPort(process.env.PORT), API_LISTEN_HOST);
}

void bootstrap();
