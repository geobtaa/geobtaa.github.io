// Netlify entry point for the editor API. All logic lives in the shared,
// host-neutral handler; this file only passes the request and settings to it.
import { onRequest } from '../../functions/api/[[path]].js';

export default request => onRequest({ request, env: process.env });

export const config = { path: '/api/*' };
