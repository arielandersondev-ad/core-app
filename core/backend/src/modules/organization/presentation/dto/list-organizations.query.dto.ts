import { IsOptional, IsString, Matches } from 'class-validator';
import { PaginationQueryDto } from '../../../../common/presentation/dto/pagination.query.dto.js';

export class ListOrganizationsQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @IsString()
  status?: string;

  /** Código ISO de dos letras, como se guarda al registrar la organización (HAG-143). */
  @IsOptional()
  @Matches(/^[A-Za-z]{2}$/, { message: 'country debe ser un código ISO de dos letras' })
  country?: string;
}
