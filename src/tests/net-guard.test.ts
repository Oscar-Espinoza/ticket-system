import https from 'node:https';
import { expect, it } from 'vitest';

it('stops a test that forgot to mock an outside service', async () => {
  await expect(fetch('https://example.com')).rejects.toMatchObject({ cause: { message: /may not connect/ } });
  const viaHttps = new Promise((resolve, reject) => https.get('https://example.com', resolve).on('error', reject));
  await expect(viaHttps).rejects.toThrow(/may not connect/);
});
