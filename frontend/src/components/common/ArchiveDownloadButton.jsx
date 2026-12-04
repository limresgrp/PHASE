import { useState } from 'react';
import { downloadArchive } from '../../api/client';

export default function ArchiveDownloadButton({ path, filename, children, className = 'rounded border border-blue-500 px-3 py-2 text-blue-500' }) {
  const [pending, setPending] = useState(false), [error, setError] = useState('');
  const download = async () => {
    setPending(true); setError('');
    try { await downloadArchive(path, filename); }
    catch (err) { setError(err.message || 'Download failed. Please retry.'); }
    finally { setPending(false); }
  };
  return <div className="space-y-2">
    <button type="button" className={`${className} disabled:opacity-50`} disabled={pending} onClick={download}>{children}</button>
    {pending && <p role="status" className="text-sm">Preparing download...</p>}
    {error && <p role="alert" className="text-sm text-red-500">{error}</p>}
  </div>;
}
