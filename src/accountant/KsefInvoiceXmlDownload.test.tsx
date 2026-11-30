import {fireEvent, render, screen, waitFor} from '@testing-library/react';
import {useApolloClient} from '@apollo/client/react';
import {DownloadKsefInvoiceXml} from '../types';
import {KsefInvoiceXmlDownload} from './KsefInvoiceXmlDownload';

jest.mock('@apollo/client/react', () => ({useApolloClient: jest.fn()}));

afterEach(() => {
    jest.restoreAllMocks();
});

test('downloads the source XML on demand using the server filename and releases the blob URL', async () => {
    const query = jest.fn().mockResolvedValue({data: {ksefInvoiceXml: {
        fileName: 'ksef-source.xml', contentBase64: btoa('<Faktura />'),
    }}});
    (useApolloClient as jest.Mock).mockReturnValue({query});
    URL.createObjectURL = jest.fn().mockReturnValue('blob:ksef');
    URL.revokeObjectURL = jest.fn();
    const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
        expect(this.download).toBe('ksef-source.xml');
        expect(this.href).toBe('blob:ksef');
        expect(this).toBeInTheDocument();
    });
    render(<KsefInvoiceXmlDownload publicId="source-id" />);
    expect(query).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', {name: 'Pobierz XML'}));
    expect(screen.getByRole('button', {name: 'Pobierz XML'})).toBeDisabled();
    await waitFor(() => expect(click).toHaveBeenCalledTimes(1));
    expect(query).toHaveBeenCalledWith({
        query: DownloadKsefInvoiceXml,
        variables: {publicId: 'source-id'},
        fetchPolicy: 'no-cache',
    });
    expect(URL.createObjectURL).toHaveBeenCalledWith(expect.objectContaining({type: 'application/xml', size: 11}));
    expect(screen.getByRole('button', {name: 'Pobierz XML'})).toBeEnabled();
    await waitFor(() => expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:ksef'), {timeout: 2000});
});

test.each(['request failure', 'missing XML'])('allows retry after %s', async failure => {
    const query = failure === 'request failure'
            ? jest.fn().mockRejectedValue(new Error('Unavailable'))
            : jest.fn().mockResolvedValue({data: {ksefInvoiceXml: null}});
    (useApolloClient as jest.Mock).mockReturnValue({query});
    render(<KsefInvoiceXmlDownload publicId="source-id" />);
    fireEvent.click(screen.getByRole('button', {name: 'Pobierz XML'}));
    expect(await screen.findByRole('alert')).toHaveTextContent('Nie udało się pobrać XML faktury.');
    expect(screen.getByRole('button', {name: 'Pobierz XML'})).toBeEnabled();
    fireEvent.click(screen.getByRole('button', {name: 'Pobierz XML'}));
    await waitFor(() => expect(query).toHaveBeenCalledTimes(2));
});
