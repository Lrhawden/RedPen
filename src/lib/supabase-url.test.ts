import { describe, expect, it } from 'vitest';
import { supabaseOrigin } from './supabase-url';

describe('supabaseOrigin', () => {
  it('keeps a plain project address', () => {
    expect(supabaseOrigin('https://abc.supabase.co')).toBe('https://abc.supabase.co');
  });
  it('drops a trailing slash, the Data API path and spaces', () => {
    expect(supabaseOrigin('https://abc.supabase.co/')).toBe('https://abc.supabase.co');
    expect(supabaseOrigin(' https://abc.supabase.co/rest/v1/ ')).toBe('https://abc.supabase.co');
  });
  it('keeps a local address with its port', () => {
    expect(supabaseOrigin('http://127.0.0.1:54321/rest/v1')).toBe('http://127.0.0.1:54321');
  });
  it('leaves an empty value empty', () => {
    expect(supabaseOrigin(undefined)).toBeUndefined();
    expect(supabaseOrigin('  ')).toBeUndefined();
  });
});
