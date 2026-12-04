export const API_BASE = '/api/v1';

const defaultHeaders = {
  Accept: 'application/json',
};

async function parseError(response) {
  try {
    const data = await response.json();
    return data.detail || data.error || JSON.stringify(data);
  } catch (err) {
    return response.statusText || 'Unknown error';
  }
}

export async function requestJSON(path, { method = 'GET', body, headers = {} } = {}) {
  const isFormData = body instanceof FormData;
  const headersToUse = isFormData
    ? { ...defaultHeaders, ...headers }
    : { ...defaultHeaders, 'Content-Type': 'application/json', ...headers };

  const options = {
    method,
    headers: headersToUse,
    body: undefined,
  };

  if (body !== undefined) {
    options.body = isFormData ? body : JSON.stringify(body);
  }

  const response = await fetch(`${API_BASE}${path}`, options);
  if (!response.ok) {
    const message = await parseError(response);
    throw new Error(message);
  }
  if (response.status === 204) return null;
  return response.json();
}

export async function requestBlob(path) {
  const response = await fetch(`${API_BASE}${path}`);
  if (!response.ok) {
    const message = await parseError(response);
    throw new Error(message);
  }
  return response.blob();
}

export async function downloadArchive(path, filename = 'report.zip') {
  // CRA's development proxy sends navigations accepting text/html to the SPA.
  // Fetch explicitly as an archive so the same forwarded origin reaches the API.
  const response = await fetch(`${API_BASE}${path}`, { headers: { Accept: 'application/zip' } });
  if (!response.ok) throw new Error(await parseError(response));
  const type = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (!['application/zip', 'application/x-zip-compressed', 'application/octet-stream'].includes(type)) {
    throw new Error('The download did not return a ZIP archive. The API may be serving the frontend page; check the backend/proxy and retry.');
  }
  const blob = await response.blob();
  if (!blob.size) throw new Error('The downloaded archive is empty. Please retry.');
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  try {
    link.click();
  } finally {
    link.remove();
    // Keep the URL alive until the browser has started consuming the download.
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export async function requestBlobWithBody(path, { method = 'POST', body, headers = {} } = {}) {
  const options = {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  };
  const response = await fetch(`${API_BASE}${path}`, options);
  if (!response.ok) {
    const message = await parseError(response);
    throw new Error(message);
  }
  return response.blob();
}
