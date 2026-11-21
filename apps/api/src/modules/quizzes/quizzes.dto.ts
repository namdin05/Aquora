import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  MAX_QUIZ_QUESTIONS,
  QUIZ_STATUSES,
  QUIZ_VISIBILITIES,
  type DuplicateQuizRequest,
  type ImportQuestionsFileRequest,
  type PublishQuizRequest,
  type QuestionInput,
  type QuizQuery,
  type QuizStatus,
  type QuizVisibility,
  type SaveQuizRequest,
  type UpdateQuizVisibilityRequest,
} from '@aquora/contracts';
import { PageQueryDto } from '../../common/http/pagination.dto';

// Request DTO của mô-đun quizzes. Mỗi lớp `implements` kiểu ở @aquora/contracts để không lệch hợp đồng.
// Bản nháp cho phép chuỗi rỗng; điều kiện xuất bản (RB-01, RB-02) kiểm tra ở service, không ở đây.

export class QuizQueryDto extends PageQueryDto implements QuizQuery {
  @ApiPropertyOptional({ enum: QUIZ_STATUSES })
  @IsOptional()
  @IsIn(QUIZ_STATUSES)
  status?: QuizStatus;
}

export class QuestionInputDto implements QuestionInput {
  @ApiProperty({ maxLength: 500 })
  @IsString()
  @MaxLength(500, { message: 'Câu hỏi tối đa 500 ký tự.' })
  text!: string;

  @ApiProperty({ type: [String], minItems: 4, maxItems: 4 })
  @IsArray()
  @ArrayMinSize(4, { message: 'Mỗi câu có đúng 4 lựa chọn.' })
  @ArrayMaxSize(4, { message: 'Mỗi câu có đúng 4 lựa chọn.' })
  @IsString({ each: true })
  @MaxLength(200, { each: true, message: 'Lựa chọn tối đa 200 ký tự.' })
  options!: [string, string, string, string];

  @ApiProperty({ type: Number, nullable: true, minimum: 0, maximum: 3 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(3)
  correctIndex!: number | null;
}

export class SaveQuizDto implements SaveQuizRequest {
  @ApiProperty({ maxLength: 120 })
  @IsString()
  @MaxLength(120, { message: 'Tên quiz tối đa 120 ký tự.' })
  title!: string;

  @ApiProperty({ maxLength: 500 })
  @IsString()
  @MaxLength(500, { message: 'Mô tả tối đa 500 ký tự.' })
  description!: string;

  @ApiProperty({ type: [QuestionInputDto], maxItems: MAX_QUIZ_QUESTIONS })
  @IsArray()
  @ArrayMaxSize(MAX_QUIZ_QUESTIONS, {
    message: `Một quiz tối đa ${MAX_QUIZ_QUESTIONS} câu.`,
  })
  @ValidateNested({ each: true })
  @Type(() => QuestionInputDto)
  questions!: QuestionInputDto[];

  @ApiProperty({
    minimum: 1,
    description: 'Version đang sửa (QuizDetail.version)',
  })
  @IsInt()
  @Min(1)
  version!: number;
}

export class UpdateQuizVisibilityDto implements UpdateQuizVisibilityRequest {
  @ApiProperty({ enum: QUIZ_VISIBILITIES })
  @IsIn(QUIZ_VISIBILITIES)
  visibility!: QuizVisibility;
}

export class PublishQuizDto implements PublishQuizRequest {
  @ApiProperty({ enum: QUIZ_VISIBILITIES, default: 'PRIVATE' })
  @IsIn(QUIZ_VISIBILITIES)
  visibility!: QuizVisibility;
}

export class DuplicateQuizDto implements DuplicateQuizRequest {
  @ApiPropertyOptional({ maxLength: 120 })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  title?: string;
}

export class ImportQuestionsDto implements ImportQuestionsFileRequest {
  @ApiProperty({ example: 'csc10004-cau-hoi.xlsx', maxLength: 255 })
  @IsString()
  @IsNotEmpty({ message: 'Thiếu tên file.' })
  @MaxLength(255, { message: 'Tên file tối đa 255 ký tự.' })
  fileName!: string;

  @ApiProperty({ description: 'Nội dung file mã hoá Base64 (tối đa 2 MB).' })
  @IsString()
  @IsNotEmpty({ message: 'Thiếu nội dung file.' })
  @MaxLength(3_000_000, { message: 'File vượt quá giới hạn 2 MB.' })
  contentBase64!: string;

  @ApiPropertyOptional({ maxLength: 120 })
  @IsOptional()
  @IsString()
  @MaxLength(120, { message: 'Tên quiz tối đa 120 ký tự.' })
  title?: string;
}
