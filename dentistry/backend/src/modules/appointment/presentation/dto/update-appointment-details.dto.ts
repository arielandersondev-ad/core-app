import { IsInt, IsISO8601, IsString, IsUUID, Min, ValidateIf } from 'class-validator';

export class UpdateAppointmentDetailsDto {
  @IsInt()
  @Min(1)
  rowVersion: number;

  @ValidateIf((_, value: unknown) => value !== null)
  @IsUUID('all')
  practitionerMembershipId: string | null;

  @IsISO8601()
  scheduledStartAt: string;

  @IsISO8601()
  scheduledEndAt: string;

  @ValidateIf((_, value: unknown) => value !== null)
  @IsString()
  reason: string | null;
}
