import { ArgumentsHost, Catch, ExceptionFilter, HttpStatus } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Response } from 'express';

// Map Prisma errors to HTTP answers.
//   P2025 = the row does not exist        -> 404
//   P2002 = unique constraint violation  -> 409
@Catch(Prisma.PrismaClientKnownRequestError)
export class PrismaExceptionFilter implements ExceptionFilter {
  catch(exception: Prisma.PrismaClientKnownRequestError, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();

    if (exception.code === 'P2025') {
      response.status(HttpStatus.NOT_FOUND).json({ statusCode: 404, message: 'not found' });
      return;
    }
    if (exception.code === 'P2002') {
      response.status(HttpStatus.CONFLICT).json({ statusCode: 409, message: 'duplicate record' });
      return;
    }

    response
      .status(HttpStatus.INTERNAL_SERVER_ERROR)
      .json({ statusCode: 500, message: 'database error' });
  }
}
