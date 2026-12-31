import { useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import Investigations from '../src/pages/investigations.jsx';

function Page() {
  const [reports, setReports] = useState([]);
  return <Investigations reports={reports} setReports={setReports} reportsLive toast={vi.fn()}/>;
}

afterEach(() => vi.unstubAllGlobals());

it('requests the first page of the new ordering even when looking at a later page', async () => {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async url => {
    const params = new URL(url, 'http://localhost').searchParams;
    calls.push([params.get('sort'), params.get('offset')]);
    const report = { id: 'r1', transactionId: 'tx1', verdict: 'UNCERTAIN', amount: 10 };
    return { ok: true, json: async () => ({ reports: [report], total: 21 }) };
  }));
  render(<Page/>);
  fireEvent.click(await screen.findByRole('button', { name: 'Next page' }));
  await waitFor(() => expect(calls.at(-1)).toEqual(['newest', '10']));
  fireEvent.click(screen.getByText('Newest'));
  fireEvent.click(screen.getByText('Lowest confidence'));
  await waitFor(() => expect(calls.at(-1)).toEqual(['confidence_asc', '0']));
  expect(screen.getByRole('button', { name: 'Previous page' })).toBeDisabled();
});
