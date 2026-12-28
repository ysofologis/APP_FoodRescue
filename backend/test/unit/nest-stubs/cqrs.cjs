// Stub for @nestjs/cqrs used by command handlers in unit tests (ESM-only
// on the real package; see common.cjs header for why).
module.exports = {
  CommandHandler: () => () => undefined,
  QueryHandler: () => () => undefined,
  EventsHandler: () => () => undefined,
  EventBus: class {},
  CommandBus: class {},
  QueryBus: class {},
};
