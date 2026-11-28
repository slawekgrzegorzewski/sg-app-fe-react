import {fireEvent, render, screen, waitFor} from '@testing-library/react';
import {useApolloClient, useMutation, useQuery} from '@apollo/client/react';
import {KsefImportPanel} from './KsefImportPanel';
import {
    GetKsefImports,
    KsefEnvironment,
    KsefImportStatus,
    KsefInvoiceDirection,
    KsefInvoiceStatus,
    SaveKsefConnection,
} from '../types';

jest.mock('@apollo/client/react', () => ({useApolloClient: jest.fn(), useMutation: jest.fn(), useQuery: jest.fn()}));

const start = jest.fn();
const save = jest.fn();
const refetch = jest.fn().mockResolvedValue({});
const startPolling = jest.fn();
const stopPolling = jest.fn();
const onImported = jest.fn().mockResolvedValue({});
let configured = true;
let run: any;

beforeEach(() => {
    jest.clearAllMocks();
    onImported.mockResolvedValue({});
    refetch.mockResolvedValue({});
    configured = true;
    run = undefined;
    (useMutation as unknown as jest.Mock).mockImplementation(
            mutation => [mutation === SaveKsefConnection ? save : start, {loading: false}]);
    (useApolloClient as unknown as jest.Mock).mockReturnValue({query: jest.fn()});
    (useQuery as unknown as jest.Mock).mockImplementation(query => query === GetKsefImports
            ? {data: {ksefConnection: {configured, nip: '5265877635', environment: 'TEST'}, ksefImports: run ? [run] : []},
                loading: false, refetch, startPolling, stopPolling}
            : {data: {ksefImportInvoices: run ? [{publicId: 'source', invoiceNumber: 'FV/1', ksefNumber: 'KSeF/1',
                status: KsefInvoiceStatus.ReviewRequired, reviewReason: 'Sprawdź zaliczkę'}] : []}, loading: false, refetch});
});

test('saves a shared connection with a masked token and refreshes the configuration', async () => {
    configured = false;
    save.mockResolvedValue({});
    render(<KsefImportPanel month="2026-11" onImported={onImported} />);
    fireEvent.click(screen.getByRole('button', {name: 'Import z KSeF'}));
    expect(screen.queryByRole('button', {name: 'Pobierz faktury z KSeF'})).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/token/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', {name: 'Skonfiguruj połączenie KSeF'}));
    const tokenField = screen.getByLabelText(/token/i);
    expect(tokenField).toHaveAttribute('type', 'password');
    expect(tokenField).toHaveValue('');
    fireEvent.change(tokenField, {target: {value: 'test-token'}});
    fireEvent.click(screen.getByRole('button', {name: 'Zapisz połączenie'}));

    await waitFor(() => expect(save).toHaveBeenCalledWith({variables: {
        nip: '5265877635',
        environment: KsefEnvironment.Test,
        token: 'test-token',
    }}));
    await waitFor(() => expect(screen.queryByLabelText(/token/i)).not.toBeInTheDocument());
    expect(refetch).toHaveBeenCalled();
});

test('starts purchase import and refreshes documents when background import finishes', async () => {
    const pending = {publicId: 'run', status: KsefImportStatus.Pending, direction: KsefInvoiceDirection.Purchase,
        createdAt: '2026-11-01T12:00:00Z', importedCount: 0, duplicateCount: 0, reviewCount: 0};
    start.mockImplementation(async () => {
        run = {...pending};
        return {data: {startKsefImport: run}};
    });
    const view = render(<KsefImportPanel month="2026-11" onImported={onImported} />);
    fireEvent.click(screen.getByRole('button', {name: 'Import z KSeF'}));
    fireEvent.change(screen.getByLabelText('Zapis w KSeF od'), {target: {value: '2026-11-01'}});
    fireEvent.change(screen.getByLabelText('Zapis w KSeF do'), {target: {value: '2026-11-02'}});
    fireEvent.click(screen.getByRole('button', {name: 'Pobierz faktury z KSeF'}));
    await waitFor(() => expect(start).toHaveBeenCalledWith({variables: {input: {
        dateFrom: '2026-11-01', dateTo: '2026-11-02', direction: KsefInvoiceDirection.Purchase,
    }}}));
    await waitFor(() => expect(startPolling).toHaveBeenCalledWith(3000));
    expect(screen.getByRole('button', {name: 'Import w toku'})).toBeDisabled();
    run = {...pending, status: KsefImportStatus.Completed, importedCount: 1, reviewCount: 1};
    view.rerender(<KsefImportPanel month="2026-11" onImported={onImported} />);
    await waitFor(() => expect(onImported).toHaveBeenCalledTimes(1));
    expect(screen.getByText('Sprawdź zaliczkę')).toBeInTheDocument();
    expect(screen.getByRole('button', {name: 'Pobierz XML'})).toBeInTheDocument();
});


test('fills the selected ledger month and resets dates only when that month changes', () => {
    const view = render(<KsefImportPanel month="2024-02" onImported={onImported} />);
    fireEvent.click(screen.getByRole('button', {name: 'Import z KSeF'}));
    expect(screen.getByLabelText('Zapis w KSeF od')).toHaveValue('2024-02-01');
    expect(screen.getByLabelText('Zapis w KSeF do')).toHaveValue('2024-02-29');
    fireEvent.change(screen.getByLabelText('Zapis w KSeF do'), {target: {value: '2024-02-20'}});
    view.rerender(<KsefImportPanel month="2024-02" onImported={onImported} />);
    expect(screen.getByLabelText('Zapis w KSeF do')).toHaveValue('2024-02-20');
    view.rerender(<KsefImportPanel month="2025-02" onImported={onImported} />);
    expect(screen.getByLabelText('Zapis w KSeF od')).toHaveValue('2025-02-01');
    expect(screen.getByLabelText('Zapis w KSeF do')).toHaveValue('2025-02-28');
});

test('caps the requested period at today while retaining the end of month in the form', async () => {
    const today = new Date().toISOString().slice(0, 10);
    const month = today.slice(0, 7);
    const lastDay = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0))
            .toISOString().slice(0, 10);
    start.mockResolvedValue({data: null});
    render(<KsefImportPanel month={month} onImported={onImported} />);
    fireEvent.click(screen.getByRole('button', {name: 'Import z KSeF'}));
    expect(screen.getByLabelText('Zapis w KSeF do')).toHaveValue(lastDay);
    fireEvent.click(screen.getByRole('button', {name: 'Pobierz faktury z KSeF'}));
    await waitFor(() => expect(start).toHaveBeenCalledWith({variables: {input: {
        dateFrom: `${month}-01`, dateTo: today, direction: KsefInvoiceDirection.Purchase,
    }}}));
});
