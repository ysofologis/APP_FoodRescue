// Minimal CommonJS stand-ins for the ESM-only @nestjs/common exports used
// by application-layer handlers in unit tests. CI runs the unit suite on
// Node 20, where jest cannot require() NestJS 12's ESM build; these stubs
// provide the same class shapes (Error subclasses carrying an HTTP
// status) so instanceof assertions keep working in both runtimes.
class HttpException extends Error {
  constructor(response, status) {
    super(typeof response === 'string' ? response : response?.message ?? '');
    this.response = response;
    this._status = status;
  }
  getStatus() { return this._status; }
  getResponse() { return this.response; }
}
const make = (status, dflt) =>
  class extends HttpException {
    constructor(objectOrError) {
      super(
        typeof objectOrError === 'string' ? { message: objectOrError } : objectOrError ?? { message: dflt },
        status,
      );
    }
  };
module.exports = {
  HttpException,
  BadRequestException: make(400, 'Bad Request'),
  UnauthorizedException: make(401, 'Unauthorized'),
  ForbiddenException: make(403, 'Forbidden'),
  NotFoundException: make(404, 'Not Found'),
  ConflictException: make(409, 'Conflict'),
  UnprocessableEntityException: make(422, 'Unprocessable Entity'),
  Injectable: () => () => undefined,
  Inject: () => () => undefined,
  Logger: class { constructor() {} log() {} error() {} warn() {} },
};
