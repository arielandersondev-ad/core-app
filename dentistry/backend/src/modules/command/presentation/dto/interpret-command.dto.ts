import { Transform } from 'class-transformer';
import { IsString, Length } from 'class-validator';

export const MAX_COMMAND_TEXT_LENGTH = 300;

export class InterpretCommandDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(1, MAX_COMMAND_TEXT_LENGTH)
  text: string;
}
