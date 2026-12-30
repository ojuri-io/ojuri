import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { listReviewQueue, listSimilarDecisions, overrideDecision } from '../src/api/client.js';
import ReviewQueue from '../src/pages/review-queue.jsx';

vi.mock('../src/api/client.js', () => ({
  listReviewQueue: vi.fn(),
  listSimilarDecisions: vi.fn(),
  overrideDecision: vi.fn(),
  requestReport: vi.fn(),
  postReportMessage: vi.fn(),
}));

const row = { id: 'audit-1', transactionId: 'txn-1', amount: 100, finalDecision: 'DECLINE' };
const change = (field, value) => fireEvent.change(field, { target: { value } });
const button = name => screen.getByRole('button', { name });
const initial = () => screen.getByRole('combobox', { name: /assessment before/i });
const evidence = () => screen.getByLabelText('Key evidence ID');
const reason = () => screen.getByRole('textbox', { name: /reason/i });

function Queue() {
  const [queue, setQueue] = useState([]);
  return <ReviewQueue queue={queue} setQueue={setQueue} toast={vi.fn()} nav={vi.fn()}/>;
}

async function openReview(action = 'Release') {
  render(<Queue/>);
  fireEvent.click(await screen.findByRole('button', { name: new RegExp('^' + action) }));
}

describe('Evidence in a single queue review', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    listReviewQueue.mockResolvedValue({ rows: [row], total: 1 });
    listSimilarDecisions.mockResolvedValue([]);
    overrideDecision.mockResolvedValue({});
  });

  it('keeps a plain review unchanged without inferring a starting assessment', async () => {
    await openReview();
    expect(initial()).toHaveValue('');
    expect(screen.queryByLabelText('Key evidence ID')).not.toBeInTheDocument();
    change(reason(), 'Verified by phone');
    fireEvent.click(button('Release'));
    expect(overrideDecision).toHaveBeenCalledWith('audit-1', {
      decision: 'ACCEPT', reason: 'Verified by phone',
    });
  });

  it.each([
    ['Confirm fraud', 'ACCEPT', 'DECLINE', 'changed'],
    ['Release', 'DECLINE', 'ACCEPT', 'changed'],
    ['Release', 'ACCEPT', 'ACCEPT', 'unchanged'],
    ['Confirm fraud', 'UNDECIDED', 'DECLINE', 'resolved'],
  ])('previews and saves %s from %s', async (action, before, after, effect) => {
    await openReview(action);
    change(initial(), before);
    change(evidence(), ' E-7 ');
    const transition = `${before} → ${after} (${effect})`;
    expect(screen.getByRole('status')).toHaveTextContent(transition);
    expect(button(action)).toBeDisabled();
    change(reason(), '已核对凭证');
    fireEvent.click(button(action));
    expect(overrideDecision).toHaveBeenCalledWith('audit-1', {
      decision: after,
      ...(after === 'DECLINE' ? { fraudLabel: true } : {}),
      reason: `已核对凭证\nReviewer assessment (self-reported) · ${transition} · Evidence ID E-7`,
    });
  });

  it('blocks blank IDs and omits discarded evidence from the submission', async () => {
    await openReview();
    change(reason(), 'Verified by phone');
    change(initial(), 'DECLINE');
    change(evidence(), '  ');
    expect(button('Release')).toBeDisabled();
    change(evidence(), 'E-1');
    change(initial(), '');
    change(initial(), 'ACCEPT');
    expect(evidence()).toHaveValue('');
    change(initial(), '');
    fireEvent.click(button('Release'));
    expect(overrideDecision).toHaveBeenCalledWith('audit-1', {
      decision: 'ACCEPT', reason: 'Verified by phone',
    });
  });

  it('discards the draft if a refresh replaces the active audit row', async () => {
    await openReview();
    change(initial(), 'DECLINE');
    change(evidence(), 'E-7');
    change(reason(), 'For the first review only');
    listReviewQueue.mockResolvedValue({ rows: [{ ...row, id: 'audit-2' }], total: 1 });
    fireEvent.click(screen.getByTitle('Refresh'));
    await waitFor(() => expect(screen.queryByText('Release transaction')).not.toBeInTheDocument());
    expect(overrideDecision).not.toHaveBeenCalled();
    fireEvent.click(button(/^Release/));
    expect(initial()).toHaveValue('');
    expect(reason()).toHaveValue('');
  });

  it('clears the evidence when a reviewer cancels and changes actions by keyboard', async () => {
    await openReview();
    change(initial(), 'DECLINE');
    change(evidence(), 'E-7');
    change(reason(), 'First draft');
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.keyDown(window, { key: 'f' });
    expect(screen.getByText('Confirm as fraud')).toBeInTheDocument();
    expect(initial()).toHaveValue('');
    expect(reason()).toHaveValue('');
    expect(button('Confirm fraud')).toBeDisabled();
    expect(overrideDecision).not.toHaveBeenCalled();
  });
});
