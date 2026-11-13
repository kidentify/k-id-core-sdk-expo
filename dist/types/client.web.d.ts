import { type Client } from './core/index';
import type { ClientOptions } from './client';
export declare function createClient({ publishableKey, baseUrl, fetchImpl, deviceKeys, locale }: ClientOptions): Client;
