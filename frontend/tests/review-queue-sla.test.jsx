import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import ReviewQueue from '../src/pages/review-queue.jsx';
import { listReviewQueue, listSimilarDecisions, overrideDecision } from '../src/api/client.js';

vi.mock('../src/api/client.js', () => ({
  listReviewQueue: vi.fn(), listSimilarDecisions: vi.fn(), overrideDecision: vi.fn(),
  requestReport: vi.fn(), postReportMessage: vi.fn(),
}));

function Page() {
  const [queue, setQueue] = useState([]);
  return <ReviewQueue queue={queue} setQueue={setQueue} nav={vi.fn()} toast={vi.fn()}/>;
}

async function show(ages) {
  const rows = ages.map((ageMin, i) => ({
    id: 'audit-' + i, transactionId: 'tx-' + i, amount: 10, ageMin, finalDecision: 'DECLINE',
  }));
  listReviewQueue.mockResolvedValue({ rows, total: 50 });
  const view = render(<Page/>);
  await screen.findByTitle('Open transaction detail');
  return view;
}

const active = () => screen.getByTitle('Open transaction detail');
const jump = /Jump to next overdue review/;

beforeEach(() => {
  vi.resetAllMocks();
  listSimilarDecisions.mockResolvedValue([]);
});

it('uses the four-hour boundary, skips younger cases and wraps on this page', async () => {
  await show([239, 240, 10, 300]);
  const button = screen.getByRole('button', { name: jump });
  expect(button).toHaveTextContent('2 over 4h SLA');
  expect(active()).toHaveTextContent('tx-0');
  for (const expected of ['tx-1', 'tx-3', 'tx-1']) {
    fireEvent.click(button);
    expect(active()).toHaveTextContent(expected);
  }
  expect(listReviewQueue).toHaveBeenCalledTimes(1);
  expect(overrideDecision).not.toHaveBeenCalled();
});

it('can wrap back to index zero without altering a bulk selection', async () => {
  const { container } = await show([321, 10, 250]);
  fireEvent.click(container.querySelector('.toggle'));
  fireEvent.click(container.querySelector('[data-focused="1"] .checkbox'));
  const button = screen.getByRole('button', { name: jump });
  fireEvent.click(button);
  expect(container.querySelector('[data-focused="1"] .checkbox')).not.toHaveClass('checked');
  fireEvent.click(button);
  expect(container.querySelector('[data-focused="1"] .checkbox')).toHaveClass('checked');
  expect(overrideDecision).not.toHaveBeenCalled();
});

it('keeps a passive count when only recent rows are visible', async () => {
  await show([0, 239]);
  expect(screen.getByText('0 over 4h SLA')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: jump })).toBeNull();
});
