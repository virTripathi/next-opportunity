import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ApplicationTrackerView } from '../components/ApplicationTrackerView';
import { api } from '../api/client';
import type { JobApplicationRecord } from '@runglane/shared-types';

vi.mock('../api/client', () => ({
  api: {
    getApplications: vi.fn(),
    updateApplication: vi.fn(),
    deleteApplication: vi.fn(),
  },
}));

describe('ApplicationTrackerView (Kanban Pipeline)', () => {
  const mockApplications = [
    {
      id: 'app-1',
      userId: 'user-1',
      jobId: 'job-101',
      status: 'SAVED',
      notes: 'Initial bookmark',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      job: {
        id: 'job-101',
        title: 'Senior Distributed Systems Architect',
        company: 'Stripe',
        location: 'Remote',
        workMode: 'remote',
        seniority: 'senior',
        canonicalUrl: 'https://stripe.com/jobs/101',
      },
    },
    {
      id: 'app-2',
      userId: 'user-1',
      jobId: 'job-102',
      status: 'APPLIED',
      notes: 'Applied with tailored resume',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      job: {
        id: 'job-102',
        title: 'Staff Fullstack Engineer',
        company: 'Vercel',
        location: 'San Francisco, CA',
        workMode: 'hybrid',
        seniority: 'staff',
        canonicalUrl: 'https://vercel.com/careers/102',
      },
    },
  ] as unknown as JobApplicationRecord[];

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders all 5 pipeline columns and header badges', async () => {
    vi.mocked(api.getApplications).mockResolvedValue(mockApplications);

    render(<ApplicationTrackerView />);

    expect(await screen.findByText('Saved / Backlog')).toBeInTheDocument();
    expect(screen.getAllByText('Applied').length).toBeGreaterThan(0);
    expect(screen.getByText('Interviewing')).toBeInTheDocument();
    expect(screen.getByText('Offer Received')).toBeInTheDocument();
    expect(screen.getByText('Archived / Rejected')).toBeInTheDocument();
  });

  it('renders application cards in their respective columns', async () => {
    vi.mocked(api.getApplications).mockResolvedValue(mockApplications);

    render(<ApplicationTrackerView />);

    expect(await screen.findByText(/Senior Distributed Systems Architect/i)).toBeInTheDocument();
    expect(screen.getByText(/Stripe/i)).toBeInTheDocument();
    expect(screen.getByText(/Staff Fullstack Engineer/i)).toBeInTheDocument();
    expect(screen.getByText(/Vercel/i)).toBeInTheDocument();
  });

  it('filters job cards based on search query', async () => {
    vi.mocked(api.getApplications).mockResolvedValue(mockApplications);

    render(<ApplicationTrackerView />);

    expect(await screen.findByText(/Senior Distributed Systems Architect/i)).toBeInTheDocument();
    expect(screen.getByText(/Staff Fullstack Engineer/i)).toBeInTheDocument();

    const searchInput = screen.getByPlaceholderText(/Filter by company, role/i);
    fireEvent.change(searchInput, { target: { value: 'Stripe' } });

    await waitFor(() => {
      expect(screen.getByText(/Senior Distributed Systems Architect/i)).toBeInTheDocument();
      expect(screen.queryByText(/Staff Fullstack Engineer/i)).not.toBeInTheDocument();
    });
  });

  it('surfaces VIEWED roles in Recently Viewed tray with Mark Applied and Open Role navigation', async () => {
    const onOpenJobDetail = vi.fn();
    vi.mocked(api.getApplications).mockResolvedValue([
      ...mockApplications,
      {
        id: 'app-viewed',
        userId: 'user-1',
        jobId: 'job-202',
        status: 'VIEWED',
        notes: null,
        appliedAt: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        job: {
          id: 'job-202',
          title: 'Principal API Engineer',
          company: 'Linear',
          location: 'Remote',
          canonicalUrl: 'https://linear.app/careers/202',
        },
      } as any,
    ]);
    vi.mocked(api.updateApplication).mockResolvedValue({
      id: 'app-viewed',
      status: 'APPLIED',
    } as any);

    render(<ApplicationTrackerView onOpenJobDetail={onOpenJobDetail} />);

    expect(await screen.findByText(/Recently Viewed/i)).toBeInTheDocument();
    const viewedTitle = screen.getByRole('button', { name: /Principal API Engineer/i });
    fireEvent.click(viewedTitle);
    expect(onOpenJobDetail).toHaveBeenCalledWith('job-202');

    fireEvent.click(screen.getByRole('button', { name: /Mark Applied/i }));
    await waitFor(() => {
      expect(api.updateApplication).toHaveBeenCalledWith(
        'app-viewed',
        expect.objectContaining({ status: 'APPLIED' }),
      );
    });
  });

  it('shows accessible loading status, labeled filter, semantic notes button, and mobile stage tabs', async () => {
    let resolveApps!: (value: any[]) => void;
    vi.mocked(api.getApplications).mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveApps = resolve;
        }),
    );

    render(<ApplicationTrackerView />);

    expect(screen.getByRole('status')).toHaveTextContent(/Loading tracked applications/i);

    resolveApps(mockApplications);

    expect(await screen.findByText(/Senior Distributed Systems Architect/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Filter tracked applications/i)).toBeInTheDocument();

    const notesBtn = screen.getByRole('button', {
      name: /Edit notes for Senior Distributed Systems Architect/i,
    });
    fireEvent.click(notesBtn);
    expect(
      screen.getByLabelText(/Application notes for Senior Distributed Systems Architect/i),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Cancel/i }));

    expect(
      screen.getByRole('combobox', {
        name: /Change stage for Senior Distributed Systems Architect/i,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Delete Senior Distributed Systems Architect/i }),
    ).toBeInTheDocument();

    const appliedTab = screen.getByRole('tab', { name: /Applied/i });
    fireEvent.click(appliedTab);
    expect(appliedTab).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(appliedTab, { key: 'End' });
    const last = screen.getByRole('tab', { name: /Archived/i });
    expect(last).toHaveFocus();
    expect(last).toHaveAttribute('aria-selected', 'true');
    expect(document.getElementById(last.getAttribute('aria-controls')!)).toHaveAttribute(
      'role',
      'tabpanel',
    );
    fireEvent.keyDown(last, { key: 'ArrowRight' });
    expect(screen.getByRole('tab', { name: /Saved/i })).toHaveFocus();
    expect(screen.getByText('Total applications')).toBeInTheDocument();
  });
});
