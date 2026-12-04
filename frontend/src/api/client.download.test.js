import { downloadArchive } from './client';

const originalFetch = global.fetch;
const originalCreate = URL.createObjectURL, originalRevoke = URL.revokeObjectURL;

beforeEach(() => {
  jest.useFakeTimers();
  global.fetch = jest.fn();
  URL.createObjectURL = jest.fn(() => 'blob:report');
  URL.revokeObjectURL = jest.fn();
});
afterEach(() => {
  jest.runOnlyPendingTimers(); jest.useRealTimers(); jest.restoreAllMocks();
  global.fetch = originalFetch;
  URL.createObjectURL = originalCreate; URL.revokeObjectURL = originalRevoke;
});

const response = (type, blob = new Blob(['PK archive'])) => ({ ok: true, headers: { get: () => type }, blob: jest.fn().mockResolvedValue(blob) });

test('ZIP fetch uses the forwarded same-origin API with a non-HTML Accept header and downloads locally', async () => {
  global.fetch.mockResolvedValue(response('application/zip'));
  let clicked;
  jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () { clicked = { href: this.href, filename: this.download }; });
  const location = window.location.href;
  await downloadArchive('/projects/p/systems/s/comparative-reports/analyses/id/download?cluster_id=c', 'comparison.zip');
  expect(global.fetch).toHaveBeenCalledWith('/api/v1/projects/p/systems/s/comparative-reports/analyses/id/download?cluster_id=c', { headers: { Accept: 'application/zip' } });
  expect(clicked).toEqual({ href: 'blob:report', filename: 'comparison.zip' });
  expect(window.location.href).toBe(location);
  expect(document.querySelector('a[download]')).toBeNull();
  expect(URL.revokeObjectURL).not.toHaveBeenCalled();
  jest.runOnlyPendingTimers();
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:report');
});

test('SPA HTML is reported instead of downloading an HTML file or navigating away', async () => {
  global.fetch.mockResolvedValue(response('text/html; charset=utf-8'));
  await expect(downloadArchive('/bad', 'report.zip')).rejects.toThrow('did not return a ZIP archive');
  expect(URL.createObjectURL).not.toHaveBeenCalled();
});

test('API errors and empty downloads are surfaced', async () => {
  global.fetch.mockResolvedValueOnce({ ok: false, json: async () => ({ detail: 'Report not found' }) });
  await expect(downloadArchive('/missing')).rejects.toThrow('Report not found');
  global.fetch.mockResolvedValueOnce(response('application/zip', new Blob([])));
  await expect(downloadArchive('/empty')).rejects.toThrow('archive is empty');
  expect(URL.createObjectURL).not.toHaveBeenCalled();
});

test('failed browser handoff still removes the link and releases the object URL', async () => {
  global.fetch.mockResolvedValue(response('application/octet-stream'));
  jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => { throw new Error('Browser blocked download'); });
  await expect(downloadArchive('/valid')).rejects.toThrow('Browser blocked');
  expect(document.querySelector('a[download]')).toBeNull();
  jest.runOnlyPendingTimers();
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:report');
});
