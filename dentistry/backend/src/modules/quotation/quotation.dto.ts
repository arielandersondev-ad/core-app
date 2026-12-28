import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
  IsObject,
} from 'class-validator';

class ItemDto {
  @IsUUID() serviceId: string;
  @IsInt() @Min(1) @Max(9999) quantity: number;
  @IsInt() @Min(0) @Max(2147483647) unitPriceMinor: number;
  @IsInt() @Min(0) @Max(2147483647) basePriceMinor: number;
}

export class DraftDto {
  @IsString() @Matches(/\S/) @MaxLength(120) title: string;
  @IsOptional() @IsUUID() patientId?: string | null;
  @Matches(/^[A-Z]{3}$/) currency: string;
  @IsOptional() @IsString() @MaxLength(10) validUntilDate?: string | null;
  @IsOptional() @IsString() @MaxLength(2000) notes?: string | null;
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ArrayUnique((item: ItemDto) => item?.serviceId)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => ItemDto)
  items: ItemDto[];
}

export class EditDraftDto extends DraftDto {
  @IsInt() @Min(1) @Max(2147483646) rowVersion: number;
}
export class VersionDto {
  @IsInt() @Min(1) @Max(2147483646) rowVersion: number;
}

export class ConvertQuotationDto extends VersionDto {
  @IsUUID() patientId: string;
  @IsString() @Matches(/\S/) @MaxLength(120) title: string;
  @IsOptional() @IsInt() @Min(1) @Max(1000) estimatedSessions?: number | null;
}
