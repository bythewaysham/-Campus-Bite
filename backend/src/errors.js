import { logger } from './logger.js';

export class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function errorHandler(error, _request, response, _next) {
  if (error instanceof HttpError) {
    return response.status(error.status).json({
      success: false,
      message: error.message,
      errors: [],
      error: { code: error.code, message: error.message },
    });
  }

  if (error?.name === 'ZodError') {
    return response.status(400).json({
      success: false,
      message: 'Please check the submitted details.',
      errors: error.issues.map((issue) => ({
        field: issue.path.join('.'),
        message: issue.message,
      })),
      error: { code: 'VALIDATION_ERROR', message: 'Please check the submitted details.' },
    });
  }

  if (error?.code === 'P2002') {
    return response.status(409).json({
      success: false,
      message: 'A record with these details already exists.',
      errors: [],
      error: { code: 'CONFLICT', message: 'A record with these details already exists.' },
    });
  }

  if (error?.code === 'P2025') {
    return response.status(404).json({
      success: false,
      message: 'The requested record was not found.',
      errors: [],
      error: { code: 'NOT_FOUND', message: 'The requested record was not found.' },
    });
  }

  if (error?.code === 'P2034') {
    return response.status(409).json({
      success: false,
      message: 'A concurrent update occurred. Retry the request using the same idempotency key.',
      errors: [],
      error: { code: 'CONCURRENT_UPDATE', message: 'Retry the request.' },
    });
  }

  if (error?.name === 'MulterError') {
    const status = error.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
    return response.status(status).json({
      success: false,
      message: error.code === 'LIMIT_FILE_SIZE'
        ? 'Image exceeds the 5 MB upload limit.'
        : 'Image upload request is invalid.',
      errors: [],
      error: { code: error.code, message: error.message },
    });
  }
  if (error instanceof SyntaxError && error.status === 400 && 'body' in error) {
    return response.status(400).json({
      success: false,
      message: 'Request body must contain valid JSON.',
      errors: [],
      error: { code: 'INVALID_JSON', message: 'Request body must contain valid JSON.' },
    });
  }

  logger.error({ err: error }, 'Unhandled API error');
  return response.status(500).json({
    success: false,
    message: 'An unexpected server error occurred.',
    errors: [],
    error: { code: 'INTERNAL_ERROR', message: 'An unexpected server error occurred.' },
  });
}
