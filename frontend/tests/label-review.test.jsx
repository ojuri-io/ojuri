import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import Labels, { parseLabelLines } from '../src/pages/labels.jsx';

describe('Label review before submitting', () => {
  it('distinguishes repeated aliases from changed outcomes and counts each conflict once', () => {
    const parsed = parseLabelLines('x,yes\nx,1\ny,legit\nx,0\nx\ny,false\nz,maybe', true);
    expect(parsed.duplicates).toBe(4);
    expect(parsed.conflicts).toBe(1);
    expect(parsed.fraud).toBe(1);
    expect(parsed.labels.map(item => item.transaction_id)).toEqual(['x', 'y']);
    expect(parsed.errors).toHaveLength(1);
  });

  it('updates the preview when a bare ID changes verdict and respects read-only access', () => {
    render(<Labels toast={vi.fn()} user={{ permissions: [] }} />);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'x,legit\nx\ny' } });
    expect(screen.getByRole('status')).toHaveTextContent('2 fraud · 0 legitimate');
    expect(screen.getByRole('status')).toHaveTextContent('Conflicting IDs: 1');
    fireEvent.change(screen.getByLabelText(/Default verdict/), { target: { value: 'legit' } });
    expect(screen.getByRole('status')).toHaveTextContent('0 fraud · 2 legitimate');
    expect(screen.getByRole('status')).not.toHaveTextContent('Conflicting');
    expect(screen.getByRole('button', { name: /Apply/ })).toBeDisabled();
  });
});
