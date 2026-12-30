import { useState } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  listReviewQueue, listSimilarDecisions, overrideDecision, postReportMessage, requestReport,
} from '../src/api/client.js';
import ReviewQueue from '../src/pages/review-queue.jsx';

vi.mock('../src/api/client.js', () => ({
  listReviewQueue: vi.fn(), listSimilarDecisions: vi.fn(), overrideDecision: vi.fn(),
  postReportMessage: vi.fn(), requestReport: vi.fn(),
}));

const row = { id: 'audit-1', transactionId: 'txn-1', amount: 100, finalDecision: 'DECLINE' };
const report = { id: 'report-1', transactionId: 'txn-1' };
const toast = vi.fn();
const send = () => screen.getByRole('button', { name: 'Send to FIA' });
const check = () => screen.getByLabelText('Next evidence to check');
const reason = () => screen.getByLabelText('Why this check matters');
const change = (field, value) => fireEvent.change(field, { target: { value } });

function Queue() {
  const [queue, setQueue] = useState([]);
  return <ReviewQueue queue={queue} setQueue={setQueue} toast={toast} nav={vi.fn()}/>;
}

async function openRequest() {
  render(<Queue/>);
  fireEvent.click(await screen.findByRole('button', { name: /Need info/ }));
  change(check(), '  Check receipt E-7 ');
  change(reason(), ' 核对收款方是否一致 ');
}

describe('Need info in the review queue', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    listReviewQueue.mockResolvedValue({ rows: [row], total: 1 });
    listSimilarDecisions.mockResolvedValue([]);
    requestReport.mockResolvedValue(report);
    postReportMessage.mockImplementation(async (id, content) => ({
      report_id: id, user_turn: { role: 'user', content },
    }));
  });

  it('sends the next check and its rationale in one turn and leaves the row pending', async () => {
    await openRequest();
    fireEvent.click(send());
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.stringMatching(/sent/i), 'success'));
    expect(requestReport).toHaveBeenCalledWith('txn-1');
    expect(postReportMessage).toHaveBeenCalledTimes(1);
    expect(postReportMessage).toHaveBeenCalledWith('report-1',
      'Next evidence to check — Check receipt E-7\nReason — 核对收款方是否一致');
    expect(toast.mock.calls[0][0]).not.toMatch(/tag/i);
    expect(overrideDecision).not.toHaveBeenCalled();
    expect(screen.getByTitle('Open transaction detail')).toHaveTextContent('txn-1');
  });

  it('opens with the keyboard and requires both fields without seeded case details', async () => {
    render(<Queue/>);
    await screen.findByRole('button', { name: /Need info/ });
    fireEvent.keyDown(window, { key: 'N' });
    expect(check()).toHaveValue('');
    expect(reason()).toHaveValue('');
    change(check(), 'Check the receipt');
    change(reason(), '   ');
    expect(send()).toBeDisabled();
    change(reason(), 'Verify recipient');
    change(check(), '  ');
    expect(send()).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(requestReport).not.toHaveBeenCalled();
  });

  it.each([
    { ...report, id: null },
    { ...report, transactionId: 'other' },
    { ...report, featuresSnapshot: { audit_id: 'old' } },
  ])('refuses an unverified report %o', async result => {
    requestReport.mockResolvedValue(result);
    await openRequest();
    fireEvent.click(send());
    expect(await screen.findByRole('alert')).toHaveTextContent(/report/i);
    expect(postReportMessage).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
  });

  it('does not claim success or send twice while a message is pending', async () => {
    let finish;
    postReportMessage.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    await openRequest();
    const submit = send();
    fireEvent.click(submit);
    await waitFor(() => expect(postReportMessage).toHaveBeenCalledTimes(1));
    expect(submit).toBeDisabled();
    fireEvent.click(submit);
    expect(toast).not.toHaveBeenCalled();
    await act(async () => finish({ report_id: 'wrong' }));
    expect(screen.getByRole('alert')).toHaveTextContent(/conversation/i);
    expect(postReportMessage).toHaveBeenCalledTimes(1);
    expect(toast).not.toHaveBeenCalled();
  });

  it('keeps the draft and warns about partial writes on generation failure', async () => {
    postReportMessage.mockRejectedValueOnce(new Error('Generation failed'));
    await openRequest();
    fireEvent.click(send());
    expect(await screen.findByRole('alert')).toHaveTextContent(/conversation/i);
    expect(reason()).toHaveValue(' 核对收款方是否一致 ');
    expect(toast).not.toHaveBeenCalled();
    expect(overrideDecision).not.toHaveBeenCalled();
  });

  it('allows a retry after report lookup fails without losing the rationale', async () => {
    requestReport.mockRejectedValueOnce(new Error('Offline'));
    await openRequest();
    fireEvent.click(send());
    expect(await screen.findByRole('alert')).toHaveTextContent('No follow-up was sent');
    expect(postReportMessage).not.toHaveBeenCalled();
    expect(check()).toHaveValue('  Check receipt E-7 ');
    fireEvent.click(send());
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.any(String), 'success'));
    expect(postReportMessage).toHaveBeenCalledTimes(1);
  });

  it('does not post a stale draft if the queue changes during lookup', async () => {
    let finish;
    requestReport.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    await openRequest();
    fireEvent.click(send());
    listReviewQueue.mockResolvedValue({ rows: [{ ...row, id: 'audit-2', transactionId: 'txn-2' }], total: 1 });
    fireEvent.click(screen.getByTitle('Refresh'));
    await waitFor(() => expect(screen.getByTitle('Open transaction detail')).toHaveTextContent('txn-2'));
    await act(async () => finish(report));
    expect(postReportMessage).not.toHaveBeenCalled();
    expect(screen.queryByText('Ask FIA for more info')).not.toBeInTheDocument();
  });
});
