import {fireEvent, render, screen, waitFor, within} from '@testing-library/react';
import {useApolloClient, useMutation, useQuery} from '@apollo/client/react';
import {KsefImportPanel} from './KsefImportPanel';
import {
    ApproveKsefInvoice,
    CounterpartyKind,
    GetKsefImportInvoices,
    GetKsefInvoiceLines,
    GetKsefImports,
    KsefCounterparties,
    KsefEnvironment,
    KsefImportStatus,
    KsefInvoiceDirection,
    KsefInvoiceStatus,
    RejectKsefInvoice,
    RestoreKsefInvoice,
    SaveKsefConnection,
    SaveCounterpartyWithConflict,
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
            mutation => [mutation === SaveKsefConnection ? save : start, {loading: false, reset: jest.fn()}]);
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

test('refreshes downloaded invoices when the background job finishes', async () => {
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
    run = {...pending, status: KsefImportStatus.Completed, importedCount: 0, reviewCount: 1};
    view.rerender(<KsefImportPanel month="2026-11" onImported={onImported} />);
    await waitFor(() => expect(refetch).toHaveBeenCalledTimes(2));
    expect(onImported).not.toHaveBeenCalled();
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

test('suggests a catalog match, compares data and lets the user choose KSeF data or reject', async () => {
    const approve = jest.fn().mockResolvedValue({});
    const reject = jest.fn().mockResolvedValue({});
    const downloaded = {
        publicId: 'downloaded',
        invoiceNumber: 'FV/2',
        ksefNumber: 'KSeF/2',
        direction: KsefInvoiceDirection.Purchase,
        status: KsefInvoiceStatus.Downloaded,
        counterparty: {name: 'Firma z KSeF', address: 'Adres z KSeF', taxId: '123', suggestedPublicId: 'matched'},
    };
    (useMutation as unknown as jest.Mock).mockImplementation(operation => {
        if (operation === ApproveKsefInvoice) {
            return [approve, {loading: false, reset: jest.fn()}];
        }
        if (operation === RejectKsefInvoice) {
            return [reject, {loading: false, reset: jest.fn()}];
        }
        return [start, {loading: false, reset: jest.fn()}];
    });
    (useQuery as unknown as jest.Mock).mockImplementation(query => {
        if (query === KsefCounterparties) {
            return {data: {counterparties: [{
                publicId: 'matched', name: 'Firma z katalogu', address: 'Adres katalogowy',
                taxId: '123', kind: CounterpartyKind.Supplier, active: true,
            }]}};
        }
        if (query === GetKsefImportInvoices) {
            return {data: {ksefImportInvoices: [downloaded]}, refetch};
        }
        return {data: {ksefConnection: {configured: false}, ksefImports: []}, refetch, startPolling, stopPolling};
    });
    render(<KsefImportPanel month="2026-11" onImported={onImported} />);
    fireEvent.click(screen.getByRole('button', {name: 'Import z KSeF'}));
    const select = screen.getByRole('combobox', {name: 'Dane kontrahenta'});
    expect(select).toHaveTextContent('Firma z katalogu');
    expect(screen.queryByText('Różnice w danych kontrahenta')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', {name: 'Dane kontrahenta różnią się od bazy danych'}));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('region', {name: 'Istniejące dane'})).toHaveTextContent('Adres katalogowy');
    expect(within(dialog).getByRole('region', {name: 'Nowe dane'})).toHaveTextContent('Adres z KSeF');
    fireEvent.click(within(dialog).getByRole('button', {name: 'Anuluj'}));
    fireEvent.mouseDown(select);
    fireEvent.click(screen.getByRole('option', {name: 'Użyj danych z KSeF'}));
    fireEvent.click(screen.getByRole('button', {name: 'Importuj do księgowości'}));
    await waitFor(() => expect(approve).toHaveBeenCalledWith({
        variables: {publicId: 'downloaded', counterpartyPublicId: undefined},
    }));
    const rejectButton = screen.getByRole('button', {name: 'Odrzuć'});
    await waitFor(() => expect(rejectButton).toBeEnabled());
    fireEvent.click(rejectButton);
    await waitFor(() => expect(reject).toHaveBeenCalledWith({variables: {publicId: 'downloaded'}}));
});

test('imports checked invoices with their individual choices and keeps failures checked for rejection', async () => {
    const approve = jest.fn().mockResolvedValueOnce({}).mockRejectedValueOnce(new Error('Błąd zapisu'));
    const reject = jest.fn().mockResolvedValue({});
    const counterparty = {name: 'Firma z KSeF', address: 'Adres', taxId: '123', suggestedPublicId: 'matched'};
    const first = {
        publicId: 'first',
        invoiceNumber: 'FV/10',
        ksefNumber: 'KSeF/10',
        direction: KsefInvoiceDirection.Purchase,
        status: KsefInvoiceStatus.Downloaded,
        counterparty,
    };
    const second = {...first, publicId: 'second', invoiceNumber: 'FV/11', ksefNumber: 'KSeF/11'};
    (useMutation as unknown as jest.Mock).mockImplementation(operation => {
        if (operation === ApproveKsefInvoice) {
            return [approve, {loading: false, reset: jest.fn()}];
        }
        if (operation === RejectKsefInvoice) {
            return [reject, {loading: false, reset: jest.fn()}];
        }
        return [start, {loading: false, reset: jest.fn()}];
    });
    (useQuery as unknown as jest.Mock).mockImplementation(query => {
        if (query === KsefCounterparties) {
            return {data: {counterparties: [{
                ...counterparty, publicId: 'matched', kind: CounterpartyKind.Supplier, active: true,
            }]}};
        }
        if (query === GetKsefImportInvoices) {
            return {data: {ksefImportInvoices: [first, second]}, refetch};
        }
        return {data: {ksefConnection: {configured: false}, ksefImports: []}, refetch, startPolling, stopPolling};
    });
    render(<KsefImportPanel month="2026-11" onImported={onImported} />);
    fireEvent.click(screen.getByRole('button', {name: 'Import z KSeF'}));
    fireEvent.click(screen.getByRole('checkbox', {name: 'Zaznacz wszystkie na stronie'}));
    fireEvent.mouseDown(screen.getAllByRole('combobox', {name: 'Dane kontrahenta'})[1]);
    fireEvent.click(screen.getByRole('option', {name: 'Użyj danych z KSeF'}));
    fireEvent.click(screen.getByRole('button', {name: 'Importuj zaznaczone (2)'}));

    await waitFor(() => expect(screen.getByRole('checkbox', {name: 'FV/10'})).not.toBeChecked());
    expect(approve).toHaveBeenNthCalledWith(1, {variables: {publicId: 'first', counterpartyPublicId: 'matched'}});
    expect(approve).toHaveBeenNthCalledWith(2, {variables: {publicId: 'second', counterpartyPublicId: undefined}});
    expect(screen.getByRole('checkbox', {name: 'FV/11'})).toBeChecked();
    expect(await screen.findByText(/FV\/11 · Błąd zapisu/)).toBeInTheDocument();
    expect(onImported).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', {name: 'Odrzuć zaznaczone (1)'}));
    await waitFor(() => expect(reject).toHaveBeenCalledWith({variables: {publicId: 'second'}}));
    await waitFor(() => expect(screen.getByRole('checkbox', {name: 'FV/11'})).not.toBeChecked());
});

test('limits imported invoices to the displayed month and leaves other statuses unfiltered by date', () => {
    const view = render(<KsefImportPanel month="2026-11" onImported={onImported} />);
    fireEvent.click(screen.getByRole('button', {name: 'Import z KSeF'}));
    const filter = screen.getByRole('combobox', {name: 'Status faktury'});
    expect(filter).toHaveTextContent('Oczekujące na decyzję');
    expect(useQuery).toHaveBeenLastCalledWith(
            GetKsefImportInvoices,
            expect.objectContaining({variables: {
                importPublicId: null, page: 0,
                statuses: [KsefInvoiceStatus.Downloaded, KsefInvoiceStatus.ReviewRequired],
            }}));

    fireEvent.mouseDown(filter);
    fireEvent.click(screen.getByRole('option', {name: 'Zaimportowane'}));
    expect(useQuery).toHaveBeenLastCalledWith(
            GetKsefImportInvoices,
            expect.objectContaining({variables: {
                importPublicId: null, page: 0, statuses: [KsefInvoiceStatus.Imported], documentMonth: '2026-11-01',
            }}));

    view.rerender(<KsefImportPanel month="2026-12" onImported={onImported} />);
    expect(useQuery).toHaveBeenLastCalledWith(
            GetKsefImportInvoices,
            expect.objectContaining({variables: {
                importPublicId: null, page: 0, statuses: [KsefInvoiceStatus.Imported], documentMonth: '2026-12-01',
            }}));

    fireEvent.mouseDown(filter);
    fireEvent.click(screen.getByRole('option', {name: 'Odrzucone'}));
    expect(useQuery).toHaveBeenLastCalledWith(
            GetKsefImportInvoices,
            expect.objectContaining({variables: {
                importPublicId: null, page: 0, statuses: [KsefInvoiceStatus.Rejected],
            }}));
});

test('restores a rejected invoice and refreshes the rejected list', async () => {
    let rejected = true;
    const restore = jest.fn().mockImplementation(async () => {
        rejected = false;
        return {};
    });
    (useMutation as unknown as jest.Mock).mockImplementation(
            operation => [operation === RestoreKsefInvoice ? restore : start, {loading: false, reset: jest.fn()}]);
    (useQuery as unknown as jest.Mock).mockImplementation((
            query,
            options) => {
        if (query === GetKsefImportInvoices) {
            const rejects = options.variables.statuses.includes(KsefInvoiceStatus.Rejected);
            const rows = rejects && rejected
                    ? [{publicId: 'rejected', invoiceNumber: 'FV/20', status: KsefInvoiceStatus.Rejected}]
                    : [];
            return {data: {ksefImportInvoices: rows}, refetch};
        }
        return {data: {ksefConnection: {configured: false}, ksefImports: []}, refetch, startPolling, stopPolling};
    });
    render(<KsefImportPanel month="2026-11" onImported={onImported} />);
    fireEvent.click(screen.getByRole('button', {name: 'Import z KSeF'}));
    fireEvent.mouseDown(screen.getByRole('combobox', {name: 'Status faktury'}));
    fireEvent.click(screen.getByRole('option', {name: 'Odrzucone'}));
    fireEvent.click(screen.getByRole('button', {name: 'Cofnij odrzucenie'}));

    expect(await screen.findByText('Faktura wróciła do oczekujących na decyzję.')).toBeInTheDocument();
    expect(restore).toHaveBeenCalledWith({variables: {publicId: 'rejected'}});
    expect(refetch).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('FV/20')).not.toBeInTheDocument();
});

test('shows invoice line amounts immediately without expand or collapse controls', () => {
    (useQuery as unknown as jest.Mock).mockImplementation(query => {
        if (query === GetKsefInvoiceLines) {
            return {data: {ksefInvoiceLines: {currency: 'PLN', lines: [{
                number: '1', name: 'Usługa', net: '10.01', vat: '2.30', gross: '12.31', calculatedVat: true,
            }]}}};
        }
        if (query === GetKsefImportInvoices) {
            return {data: {ksefImportInvoices: [{
                publicId: 'invoice', invoiceNumber: 'FV/1', status: KsefInvoiceStatus.Downloaded,
            }]}, refetch};
        }
        return {data: {ksefConnection: {configured: false}, ksefImports: []}, refetch, startPolling, stopPolling};
    });
    render(<KsefImportPanel month="2026-11" onImported={onImported} />);
    fireEvent.click(screen.getByRole('button', {name: 'Import z KSeF'}));
    expect(screen.queryByRole('button', {name: 'Pokaż pozycje'})).not.toBeInTheDocument();
    expect(screen.queryByRole('button', {name: 'Ukryj pozycje'})).not.toBeInTheDocument();
    expect(useQuery).toHaveBeenCalledWith(GetKsefInvoiceLines, {variables: {publicId: 'invoice'}});
    expect(screen.getByRole('table', {name: 'Pozycje faktury'})).toHaveTextContent('Usługa');
    expect(screen.getByText('10,01')).toBeInTheDocument();
    expect(screen.getByText('2,30 *')).toBeInTheDocument();
    expect(screen.getByText('12,31')).toBeInTheDocument();
});


test('groups invoices by delivery date in chronological order and keeps undated invoices last', () => {
    (useQuery as unknown as jest.Mock).mockImplementation(query => {
        if (query === GetKsefImportInvoices) {
            return {data: {ksefImportInvoices: [
                {publicId: 'one', invoiceNumber: 'FV/1', documentDate: '2026-10-30'},
                {publicId: 'two', invoiceNumber: 'FV/2', documentDate: '2026-10-30'},
                {publicId: 'three', invoiceNumber: 'FV/3', documentDate: '2026-11-02'},
                {publicId: 'four', invoiceNumber: 'FV/4', documentDate: null},
            ]}, refetch};
        }
        return {data: {ksefConnection: {configured: false}, ksefImports: []}, refetch, startPolling, stopPolling};
    });
    render(<KsefImportPanel month="2026-11" onImported={onImported} />);
    fireEvent.click(screen.getByRole('button', {name: 'Import z KSeF'}));
    const groups = screen.getAllByRole('region', {name: /2026-|Brak daty/});
    expect(groups.map(group => group.getAttribute('aria-label'))).toEqual([
        '2026-10-30', '2026-11-02', 'Brak daty',
    ]);
    expect(within(groups[0]).getByText('FV/1')).toBeInTheDocument();
    expect(within(groups[0]).getByText('FV/2')).toBeInTheDocument();
    expect(within(groups[0]).getByRole('heading')).toHaveTextContent('30.10.2026');
});

test('saves merged counterparty data and refreshes the catalogue without importing the invoice', async () => {
    const reset = jest.fn();
    const existing = {
        publicId: 'matched', kind: CounterpartyKind.Supplier, name: 'Katalog',
        address: 'Adres katalogu', taxId: '123', active: true,
    };
    const merge = jest.fn().mockResolvedValue({data: {saveCounterpartyWithConflict: {saved: existing}}});
    (useMutation as unknown as jest.Mock).mockImplementation(operation => [
        operation === SaveCounterpartyWithConflict ? merge : start, {loading: false, reset},
    ]);
    (useQuery as unknown as jest.Mock).mockImplementation(query => {
        if (query === KsefCounterparties) {
            return {data: {counterparties: [existing]}, refetch};
        }
        if (query === GetKsefImportInvoices) {
            return {data: {ksefImportInvoices: [{
                publicId: 'invoice', invoiceNumber: 'FV/1', direction: KsefInvoiceDirection.Purchase,
                status: KsefInvoiceStatus.Downloaded,
                counterparty: {name: 'KSeF', address: 'Adres KSeF', taxId: '123', suggestedPublicId: 'matched'},
            }]}, refetch};
        }
        return {data: {ksefConnection: {configured: false}, ksefImports: []}, refetch, startPolling, stopPolling};
    });
    render(<KsefImportPanel month="2026-11" onImported={onImported} />);
    fireEvent.click(screen.getByRole('button', {name: 'Import z KSeF'}));
    fireEvent.click(screen.getByRole('button', {name: 'Dane kontrahenta różnią się od bazy danych'}));
    fireEvent.click(screen.getByRole('button', {name: 'Użyj istniejącego: adres kontrahenta'}));
    fireEvent.click(screen.getByRole('button', {name: 'Zapisz scalone dane'}));
    await waitFor(() => expect(merge).toHaveBeenCalledWith({variables: {
        publicId: 'matched',
        input: {kind: CounterpartyKind.Supplier, name: 'KSeF', address: 'Adres katalogu', taxId: '123', active: true},
        expected: {kind: CounterpartyKind.Supplier, name: 'Katalog', address: 'Adres katalogu', taxId: '123', active: true},
    }}));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(refetch).toHaveBeenCalledTimes(1);
    expect(start).not.toHaveBeenCalled();
});
