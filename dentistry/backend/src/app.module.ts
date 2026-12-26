import { Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { DomainExceptionFilter } from './common/presentation/http/domain-exception.filter.js';
import { PrismaModule } from './common/infrastructure/prisma.module.js';
import { RateLimitModule } from './common/http/rate-limit/rate-limit.module.js';
import { AppointmentModule } from './modules/appointment/appointment.module.js';
import { PatientModule } from './modules/patient/patient.module.js';
import { PersonModule } from './modules/person/person.module.js';
import { DentistryAuthModule } from './modules/auth/dentistry-auth.module.js';
import { HealthModule } from './modules/health/health.module.js';
import { ClinicalEncounterModule } from './modules/clinical-encounter/clinical-encounter.module.js';
import { ClinicalFileModule } from './modules/clinical-file/clinical-file.module.js';
import { TreatmentModule } from './modules/treatment/treatment.module.js';
import { DentalServiceModule } from './modules/dental-service/dental-service.module.js';
import { QuotationModule } from './modules/quotation/quotation.module.js';
import { PaymentModule } from './modules/payment/payment.module.js';
import { PractitionerModule } from './modules/practitioner/practitioner.module.js';
import { BranchModule } from './modules/branch/branch.module.js';
import { CommandModule } from './modules/command/command.module.js';
import { GoogleCalendarModule } from './modules/google-calendar/google-calendar.module.js';

import { OdontogramModule } from './modules/odontogram/odontogram.module.js';

@Module({
  imports: [
    RateLimitModule,
    HealthModule,
    PrismaModule,
    DentistryAuthModule,
    AppointmentModule,
    PatientModule,
    PersonModule,
    ClinicalEncounterModule,
    OdontogramModule,
    ClinicalFileModule,
    TreatmentModule,
    DentalServiceModule,
    QuotationModule,
    PaymentModule,
    PractitionerModule,
    BranchModule,
    CommandModule,
    GoogleCalendarModule,
  ],
  controllers: [],
  // Errores de dominio → 400/409; no controlados → 500 genérico.
  providers: [{ provide: APP_FILTER, useClass: DomainExceptionFilter }],
})
export class AppModule {}
