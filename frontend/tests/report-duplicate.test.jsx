import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { it, expect, vi, beforeEach } from 'vitest';
import Reports from '../src/pages/reports.jsx';
import { createSavedReport, updateSavedReport } from '../src/api/client.js';

vi.mock('../src/api/client.js', () => ({
  listSavedReports: async () => [{
    id: 'original', name: 'Exceptions', description: 'Review', dataSource: 'audit',
    filters: { decision: ['DECLINE'], search: 'card', pending: true },
    columns: ['reasonCodes', 'transactionId'],
  }],
  savedReportsCatalogue: async () => ({ sources: [] }),
  createSavedReport: vi.fn(async () => ({ id: 'new' })),
  updateSavedReport: vi.fn(),
  deleteSavedReport: vi.fn(),
  runSavedReport: vi.fn(),
  exportSavedReport: vi.fn(),
}));

beforeEach(() => vi.clearAllMocks());

async function open(permissions = ['*']) {
  render(<Reports user={{ permissions }} toast={vi.fn()} />);
  return screen.findByRole('button', { name: 'Duplicate Exceptions' });
}

it('requires permission to create the copy', async () => {
  expect(await open(['saved_reports:read'])).toBeDisabled();
});

it('can cancel without writing or changing the original', async () => {
  fireEvent.click(await open());
  const name = screen.getByDisplayValue('Copy of Exceptions');
  fireEvent.change(name, { target: { value: 'Another name' } });
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.getByText('Exceptions')).toBeInTheDocument();
  expect(createSavedReport).not.toHaveBeenCalled();
  expect(updateSavedReport).not.toHaveBeenCalled();
});

it('creates a new view with the selected filters and column order', async () => {
  fireEvent.click(await open());
  expect(createSavedReport).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Create report' }));
  await waitFor(() => expect(createSavedReport).toHaveBeenCalledOnce());
  const payload = createSavedReport.mock.calls[0][0];
  expect(payload).toMatchObject({
    name: 'Copy of Exceptions', description: 'Review', dataSource: 'audit',
    filters: { decision: ['DECLINE'], search: 'card', pending: true },
    columns: ['reasonCodes', 'transactionId'],
  });
  expect(payload).not.toHaveProperty('id');
  expect(updateSavedReport).not.toHaveBeenCalled();
});
