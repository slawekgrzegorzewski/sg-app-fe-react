import {fireEvent, render, screen, waitFor} from '@testing-library/react';
import {useQuery} from '@apollo/client/react';
import {KsefInvoicePreview} from './KsefInvoicePreview';
import {GetKsefInvoiceHtml} from '../types';

jest.mock('@apollo/client/react', () => ({useQuery: jest.fn()}));

beforeEach(() => {
    jest.clearAllMocks();
    (useQuery as unknown as jest.Mock).mockReturnValue({
        data: {ksefInvoiceHtml: '<!doctype html><html lang="pl"><body>Faktura</body></html>'},
    });
});

test('loads the source invoice only when opened and displays HTML in an isolated spotlight', async () => {
    render(<KsefInvoicePreview publicId="source-id" invoiceNumber="FV/1" />);
    expect(useQuery).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', {name: 'Podgląd faktury KSeF'}));
    expect(screen.getByRole('dialog', {name: 'Faktura KSeF: FV/1'})).toBeInTheDocument();
    expect(useQuery).toHaveBeenCalledWith(GetKsefInvoiceHtml, {variables: {publicId: 'source-id'}});
    const frame = screen.getByTitle('Faktura KSeF FV/1');
    expect(frame).toHaveAttribute('sandbox', '');
    expect(frame).toHaveAttribute('srcdoc', expect.stringContaining('Faktura'));
    fireEvent.click(screen.getByRole('button', {name: 'Zamknij podgląd faktury KSeF'}));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.queryByTitle('Faktura KSeF FV/1')).not.toBeInTheDocument();
});

test.each(['Escape', 'backdrop'])('closes the spotlight using %s', async method => {
    render(<KsefInvoicePreview publicId="source-id" invoiceNumber="FV/1" />);
    fireEvent.click(screen.getByRole('button', {name: 'Podgląd faktury KSeF'}));
    if (method === 'Escape') {
        fireEvent.keyDown(screen.getByRole('dialog'), {key: 'Escape', code: 'Escape'});
    } else {
        const backdrop = screen.getAllByRole('presentation').slice(-1)[0];
        fireEvent.mouseDown(backdrop);
        fireEvent.click(backdrop);
    }
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
});

test('shows loading and retry on a failed preview request', () => {
    const refetch = jest.fn();
    (useQuery as unknown as jest.Mock).mockReturnValue({loading: true});
    const view = render(<KsefInvoicePreview publicId="source-id" invoiceNumber="FV/1" />);
    fireEvent.click(screen.getByRole('button', {name: 'Podgląd faktury KSeF'}));
    expect(screen.getByText('Ładowanie podglądu faktury KSeF...')).toBeInTheDocument();
    (useQuery as unknown as jest.Mock).mockReturnValue({error: new Error('Nie udało się pobrać podglądu'), refetch});
    view.rerender(<KsefInvoicePreview publicId="source-id" invoiceNumber="FV/1" />);
    expect(screen.getByText('Nie udało się pobrać podglądu')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', {name: /ponów/i}));
    expect(refetch).toHaveBeenCalledTimes(1);
});
