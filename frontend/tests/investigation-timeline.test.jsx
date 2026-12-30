import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import Investigations from '../src/pages/investigations.jsx';

const first = { id: 'report-1', transactionId: 'txn-1', verdict: 'UNCERTAIN', amount: 100 };
const second = { ...first, id: 'report-2', transactionId: 'txn-2' };
const reply = data => ({ ok: true, json: async () => data });
const change = (field, value) => fireEvent.change(field, { target: { value } });
const button = name => screen.getByRole('button', { name });
const timeline = () => screen.getByRole('list', { name: 'Analyst evidence timeline' });
const message = () => screen.getByLabelText('Follow-up message');
const assessment = () => screen.getByLabelText('Current assessment');

function Page() {
  const [reports, setReports] = useState([]);
  return <Investigations reports={reports} setReports={setReports} reportsLive toast={vi.fn()}/>;
}

async function openThread(fetchReport) {
  vi.stubGlobal('fetch', vi.fn((url, options) =>
    url.startsWith('/fia/v1/reports?')
      ? Promise.resolve(reply({ reports: [first, second], total: 2 }))
      : fetchReport(url, options)
  ));
  render(<Page/>);
  const toggle = await screen.findByRole('button', { name: 'Conversation for txn-1' });
  expect(fetchReport).not.toHaveBeenCalled();
  fireEvent.click(toggle);
  return toggle;
}

afterEach(() => vi.unstubAllGlobals());

describe('Investigation evidence timeline', () => {
  it('replays only analyst updates in saved order and keeps ordinary turns visible', async () => {
    const conversation = [
      { role: 'user', content: '[Analyst update · Unsure · E-1]\nCheck the receipt' },
      { role: 'assistant', content: '[Analyst update · Likely fraud · Ignore]\nQuoted text' },
      { role: 'user', content: 'Other question' },
      { role: 'user', content: '[Analyst update · Likely legitimate · E-2]\n已核验' },
      { role: 'user', content: '[Analyst update · Likely legitimate · E-3]\nConfirmed' },
    ];
    const fetchReport = vi.fn().mockResolvedValue(reply({ ...first, conversation }));
    await openThread(fetchReport);
    await screen.findByText('Other question');
    const rows = within(timeline()).getAllByRole('listitem');
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent(/E-1.*Unsure/);
    expect(rows[1]).toHaveTextContent(/E-2.*Unsure → Likely legitimate/);
    expect(rows[2]).toHaveTextContent(/E-3.*unchanged/i);
    expect(screen.getByText(/Quoted text/)).toBeInTheDocument();
    expect(fetchReport).toHaveBeenCalledWith('/fia/v1/reports/report-1', expect.anything());
  });

  it('requires an evidence ID and shows a new round only after it is saved', async () => {
    const conversation = [];
    let finish;
    const fetchReport = vi.fn(async (url, options) => {
      if (options.method === 'POST') {
        const { content } = JSON.parse(options.body);
        await new Promise(resolve => { finish = resolve; });
        conversation.push({ role: 'user', content }, { role: 'assistant', content: 'Saved reply' });
        return reply({ assistant_turn: conversation[1] });
      }
      return reply({ ...first, conversation: [...conversation] });
    });
    await openThread(fetchReport);
    await screen.findByText(/No follow-ups/);
    change(assessment(), 'Unsure');
    change(message(), '核对凭证');
    change(screen.getByLabelText('Evidence ID'), '  ');
    expect(button('Send')).toBeDisabled();
    change(screen.getByLabelText('Evidence ID'), ' E-1 ');
    fireEvent.click(button('Send'));
    expect(button('Send')).toBeDisabled();
    expect(screen.queryByRole('list', { name: 'Analyst evidence timeline' })).toBeNull();
    expect(fetchReport.mock.calls[1][0]).toBe('/fia/v1/reports/report-1/messages');
    expect(JSON.parse(fetchReport.mock.calls[1][1].body)).toEqual({
      content: '[Analyst update · Unsure · E-1]\n核对凭证',
    });
    finish();
    await screen.findByText('Saved reply');
    expect(timeline()).toHaveTextContent('E-1');
    expect(assessment()).toHaveValue('');
  });

  it('preserves plain questions and reloads a partial write without inventing a reply', async () => {
    const fetchReport = vi.fn()
      .mockResolvedValueOnce(reply({ ...first, conversation: [] }))
      .mockRejectedValueOnce(new Error('Generation failed'))
      .mockResolvedValueOnce(reply({ ...first, conversation: [{ role: 'user', content: 'Check again' }] }));
    await openThread(fetchReport);
    await screen.findByText(/No follow-ups/);
    change(message(), 'Check again');
    fireEvent.click(button('Send'));
    expect(JSON.parse(fetchReport.mock.calls[1][1].body)).toEqual({ content: 'Check again' });
    await screen.findByText('Check again');
    expect(screen.getByRole('alert')).toHaveTextContent(/saved history/i);
    expect(screen.queryByText(/Generation failed/)).not.toBeInTheDocument();
    expect(fetchReport).toHaveBeenCalledTimes(3);
  });

  it('rejects a mismatched report and retries the read without sending a message', async () => {
    const fetchReport = vi.fn()
      .mockResolvedValueOnce(reply({ ...second, conversation: [{ role: 'user', content: 'Wrong report' }] }))
      .mockResolvedValueOnce(reply({ ...first, conversation: [] }));
    await openThread(fetchReport);
    fireEvent.click(await screen.findByRole('button', { name: 'Retry history' }));
    await screen.findByText(/No follow-ups/);
    expect(screen.queryByText('Wrong report')).not.toBeInTheDocument();
    expect(fetchReport).toHaveBeenCalledTimes(2);
  });

  it('loads fresh history on reopening and keeps threads separate', async () => {
    const fetchReport = vi.fn()
      .mockResolvedValueOnce(reply({ ...first, conversation: [] }))
      .mockResolvedValueOnce(reply({ ...second, conversation: [{ role: 'assistant', content: 'Other report' }] }))
      .mockResolvedValueOnce(reply({ ...first, conversation: [{ role: 'user', content: 'Later update' }] }));
    const toggle = await openThread(fetchReport);
    await screen.findByText(/No follow-ups/);
    fireEvent.click(button('Conversation for txn-2'));
    await screen.findByText('Other report');
    fireEvent.click(toggle);
    await waitFor(() => expect(screen.getByText('Later update')).toBeInTheDocument());
    expect(screen.queryByText('Other report')).toBeNull();
  });
});
