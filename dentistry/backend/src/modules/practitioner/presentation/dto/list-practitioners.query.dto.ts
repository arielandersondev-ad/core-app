import { IsOptional, IsUUID } from 'class-validator';

export class ListPractitionersQueryDto {
  @IsOptional()
  @IsUUID('all')
  branchId?: string;
}
