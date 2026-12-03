// Error con codigo HTTP. Se lanza con:  throw new HttpError(404, 'No encontrado')
export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
