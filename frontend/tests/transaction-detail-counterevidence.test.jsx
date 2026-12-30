import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { getDecision, overrideDecision } from '../src/api/client.js';
import TransactionDetail from '../src/pages/transaction-detail.jsx';

vi.mock('../src/api/client.js', () => ({
  getDecision: vi.fn(),
  overrideDecision: vi.fn(),
  requestReport: vi.fn(),
  postReportMessage: vi.fn(),
}));

function page(txn = 'txn-1', queue = []) {
  return <TransactionDetail txn={txn} queue={queue} toast={vi.fn()} nav={vi.fn()} user={{}} />;
}

const button = name => screen.getByRole('button', { name });
const change = (field, value) => fireEvent.change(field, { target: { value } });

function addItem(id, choice, why) {
  fireEvent.click(button('Add counterevidence'));
  const rows = screen.getAllByRole('group', { name: /Counterevidence/ });
  const row = within(rows[rows.length - 1]);
  change(row.getByLabelText('Evidence ID'), id);
  change(row.getByLabelText('Disposition'), choice);
  change(row.getByLabelText('Rationale'), why);
  return row;
}

describe('Counterevidence in transaction review', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    getDecision.mockImplementation(async txn => ({ id: 'audit-' + txn, transactionId: txn }));
    overrideDecision.mockResolvedValue({});
  });

  it('keeps the original reason and decision when no items are recorded', async () => {
    render(page());
    change(await screen.findByLabelText('Reason'), 'Checked with support');
    fireEvent.click(button('Confirm fraud'));
    expect(overrideDecision).toHaveBeenCalledWith('audit-txn-1', {
      decision: 'DECLINE', fraudLabel: true, reason: 'Checked with support',
    });
  });

  it('records both dispositions and their reasons independently of the release', async () => {
    render(page());
    await screen.findByLabelText('Reason');
    fireEvent.click(button('Override'));
    addItem(' E-1 ', 'accept', ' 复核通过 ');
    addItem('E-2', 'exclude', 'Different transaction');
    expect(button('Release')).toBeDisabled();
    change(screen.getByLabelText('Reason'), 'Owner verified');
    fireEvent.click(button('Release'));
    expect(overrideDecision).toHaveBeenCalledWith('audit-txn-1', {
      decision: 'ACCEPT', fraudLabel: false,
      reason: 'Owner verified\nCounterevidence [E-1] accepted — 复核通过\nCounterevidence [E-2] excluded — Different transaction',
    });
  });

  it('requires an ID, an explicit choice and a non-blank rationale for each item', async () => {
    render(page());
    change(await screen.findByLabelText('Reason'), 'Verified');
    const row = addItem('  ', '', ' ');
    const submit = button('Confirm fraud');
    expect(submit).toBeDisabled();
    change(row.getByLabelText('Evidence ID'), 'E-1');
    expect(submit).toBeDisabled();
    change(row.getByLabelText('Rationale'), 'Expired');
    expect(submit).toBeDisabled();
    change(row.getByLabelText('Disposition'), 'exclude');
    expect(submit).toBeEnabled();
    change(row.getByLabelText('Rationale'), '  ');
    expect(submit).toBeDisabled();
    expect(overrideDecision).not.toHaveBeenCalled();
  });

  it('blocks conflicting duplicates and omits removed entries', async () => {
    render(page());
    change(await screen.findByLabelText('Reason'), 'Verified');
    const first = addItem('E-1', 'accept', 'First draft');
    addItem(' E-1 ', 'exclude', 'Expired');
    expect(button('Confirm fraud')).toBeDisabled();
    expect(screen.getByRole('alert')).toHaveTextContent(/unique/i);
    fireEvent.click(first.getByRole('button', { name: 'Remove' }));
    fireEvent.click(button('Confirm fraud'));
    expect(overrideDecision).toHaveBeenCalledWith('audit-txn-1', {
      decision: 'DECLINE', fraudLabel: true,
      reason: 'Verified\nCounterevidence [E-1] excluded — Expired',
    });
  });

  it('never submits a draft from another transaction', async () => {
    const view = render(page());
    change(await screen.findByLabelText('Reason'), 'Verified');
    addItem('E-1', 'accept', 'Confirmed');
    view.rerender(page('txn-2'));
    await screen.findByText('txn-2', { selector: 'p' });
    expect(screen.getByLabelText('Reason')).toHaveValue('');
    expect(screen.queryByLabelText('Evidence ID')).not.toBeInTheDocument();
    expect(button('Confirm fraud')).toBeDisabled();
  });

  it('drops a queued draft when live data identifies a different audit row', async () => {
    let resolve;
    getDecision.mockReturnValueOnce(new Promise(done => { resolve = done; }));
    render(page('txn-1', [{
      transactionId: 'txn-1', auditId: 'old', championScore: 0.8, threshold: 0.65,
    }]));
    change(screen.getByLabelText('Reason'), 'Earlier review');
    addItem('E-1', 'accept', 'Verified');
    await act(async () => resolve({ transactionId: 'txn-1', id: 'new' }));
    expect(screen.queryByLabelText('Evidence ID')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Reason')).toHaveValue('');
    change(screen.getByLabelText('Reason'), 'Latest review');
    fireEvent.click(button('Confirm fraud'));
    expect(overrideDecision).toHaveBeenCalledWith('new', expect.objectContaining({ reason: 'Latest review' }));
  });

  it('keeps the entries available for retry without appending them twice', async () => {
    const toast = vi.fn();
    overrideDecision.mockRejectedValueOnce(new Error('Offline'));
    render(<TransactionDetail txn="txn-1" queue={[]} toast={toast} nav={vi.fn()} user={{}} />);
    change(await screen.findByLabelText('Reason'), 'Verified');
    addItem('E-1', 'exclude', 'Expired');
    fireEvent.click(button('Confirm fraud'));
    await waitFor(() => expect(toast).toHaveBeenCalledWith('Override failed · Offline', 'danger'));
    expect(screen.getByLabelText('Rationale')).toHaveValue('Expired');
    fireEvent.click(button('Confirm fraud'));
    expect(overrideDecision.mock.calls[1]).toEqual(overrideDecision.mock.calls[0]);
  });

  it('shows the saved note on a reviewed transaction without offering another edit', async () => {
    getDecision.mockResolvedValueOnce({
      id: 'audit-1', transactionId: 'txn-1', overrideDecision: 'ACCEPT',
      overrideReason: 'Verified\nCounterevidence [E-1] accepted — Matches receipt',
    });
    render(page());
    expect(await screen.findByText(/Matches receipt/)).toHaveTextContent(/E-1.*accepted/);
    expect(screen.queryByRole('button', { name: 'Add counterevidence' })).not.toBeInTheDocument();
  });
});
