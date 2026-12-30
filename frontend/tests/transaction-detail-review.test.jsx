import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { getDecision, overrideDecision, requestReport } from '../src/api/client.js';
import TransactionDetail from '../src/pages/transaction-detail.jsx';

vi.mock('../src/api/client.js', () => ({
  getDecision: vi.fn(),
  overrideDecision: vi.fn(),
  requestReport: vi.fn(),
  postReportMessage: vi.fn(),
}));

const report = { id: 'report-1', verdict: 'FRAUD_CONFIRMED', narrative: 'Report summary' };
const notice = { name: 'FIA and reviewer disagree' };

function openTransaction(fields) {
  getDecision.mockResolvedValue({
    id: 'audit-1',
    transactionId: 'txn-1',
    finalDecision: 'DECLINE',
    ...fields,
  });
  render(
    <TransactionDetail txn="txn-1" queue={[]} toast={vi.fn()} nav={vi.fn()} user={{}} />,
  );
}

describe('FIA report and reviewer decision', () => {
  beforeEach(() => vi.clearAllMocks());

  it('flags a release after requesting a report and retains the review reason', async () => {
    openTransaction({ overrideDecision: 'ACCEPT', overrideReason: 'Customer verified' });
    requestReport.mockResolvedValue({ ...report, featuresSnapshot: { audit_id: 'audit-1' } });
    const button = await screen.findByRole('button', { name: /Request FIA report/ });
    expect(screen.queryByRole('note', notice)).not.toBeInTheDocument();
    fireEvent.click(button);

    const warning = await screen.findByRole('note', notice);
    expect(warning).toHaveTextContent('ACCEPT');
    expect(warning).toHaveTextContent(/review reason/i);
    expect(screen.getByText(/Customer verified/)).toBeInTheDocument();
    expect(screen.getByText('FRAUD_CONFIRMED')).toBeInTheDocument();
    expect(overrideDecision).not.toHaveBeenCalled();
  });

  it('flags a reviewer decline even when it confirms the automated decision', async () => {
    openTransaction({ overrideDecision: 'DECLINE', fia: { ...report, verdict: 'LIKELY_LEGITIMATE' } });
    const warning = await screen.findByRole('note', notice);
    expect(warning).toHaveTextContent('DECLINE');
    expect(warning).not.toHaveTextContent(/review reason/i);
  });

  it.each([
    ['DECLINE', 'FRAUD_CONFIRMED'],
    ['ACCEPT', 'LIKELY_LEGITIMATE'],
    ['ACCEPT', 'UNCERTAIN'],
    ['DECLINE', 'UNCERTAIN'],
    [null, 'LIKELY_LEGITIMATE'],
  ])('skips reviewer %s with verdict %s', async (decision, verdict) => {
    openTransaction({ overrideDecision: decision, fia: { ...report, verdict } });
    await screen.findByText(report.narrative);
    expect(screen.queryByRole('note', notice)).not.toBeInTheDocument();
  });

  it.each([
    ['audit row', { featuresSnapshot: { audit_id: 'audit-2' } }],
    ['transaction', { transactionId: 'txn-2' }],
  ])('does not compare a requested report linked to a different %s', async (_, link) => {
    openTransaction({ overrideDecision: 'ACCEPT' });
    requestReport.mockResolvedValue({ ...report, ...link });
    fireEvent.click(await screen.findByRole('button', { name: /Request FIA report/ }));
    await screen.findByText(report.narrative);
    expect(screen.queryByRole('note', notice)).not.toBeInTheDocument();
  });
});
