import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import ArchiveDownloadButton from './ArchiveDownloadButton';
import { downloadArchive } from '../../api/client';

jest.mock('../../api/client');
beforeEach(() => { downloadArchive.mockReset(); });

test('prepares a download without navigating, disables repeat clicks, and recovers after completion', async () => {
  let finish;
  downloadArchive.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
  render(<ArchiveDownloadButton path="/report/download" filename="report.zip">Download report</ArchiveDownloadButton>);
  const button = screen.getByRole('button', { name: 'Download report' });
  fireEvent.click(button);
  expect(button).toBeDisabled();
  expect(screen.getByRole('status')).toHaveTextContent('Preparing download');
  expect(downloadArchive).toHaveBeenCalledWith('/report/download', 'report.zip');
  fireEvent.click(button);
  expect(downloadArchive).toHaveBeenCalledTimes(1);
  await act(async () => { finish(); });
  expect(button).toBeEnabled();
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
});

test('errors stay on the page and the user can retry', async () => {
  downloadArchive.mockRejectedValueOnce(new Error('Report not found')).mockResolvedValueOnce(undefined);
  render(<ArchiveDownloadButton path="/report/download">Download report</ArchiveDownloadButton>);
  fireEvent.click(screen.getByRole('button'));
  expect(await screen.findByRole('alert')).toHaveTextContent('Report not found');
  fireEvent.click(screen.getByRole('button'));
  await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
});
