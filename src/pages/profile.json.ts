import type { APIRoute } from 'astro';
import { profile } from '../utils/profile';

export const GET: APIRoute = () => new Response(JSON.stringify(profile, null, 2), {
  headers: { 'Content-Type': 'application/json; charset=utf-8' },
});
