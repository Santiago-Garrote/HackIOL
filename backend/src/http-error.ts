/** Error con status HTTP: `app.onError` lo devuelve como `{ error }` con ese status. */
export class HttpError extends Error {
  constructor(
    readonly status: 400 | 404 | 409 | 422 | 502,
    message: string,
  ) {
    super(message);
  }
}
