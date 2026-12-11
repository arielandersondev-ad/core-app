import { Module } from '@nestjs/common';
import { DentistryAuthModule } from '../auth/dentistry-auth.module.js';
import { PractitionerModule } from '../practitioner/practitioner.module.js';
import { GoogleCalendarController } from './google-calendar.controller.js';
import { GoogleCalendarService } from './google-calendar.service.js';
import { GoogleCalendarStore } from './google-calendar-store.js';
import { GoogleCalendarWorker } from './google-calendar.worker.js';

@Module({
  imports: [DentistryAuthModule, PractitionerModule],
  controllers: [GoogleCalendarController],
  providers: [GoogleCalendarService, GoogleCalendarStore, GoogleCalendarWorker],
})
export class GoogleCalendarModule {}
