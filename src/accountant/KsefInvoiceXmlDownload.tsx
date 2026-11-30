import {useState} from 'react';
import {useApolloClient} from '@apollo/client/react';
import {Alert, Button, Stack} from '@mui/material';
import {DownloadKsefInvoiceXml, DownloadKsefInvoiceXmlQuery} from '../types';

type KsefInvoiceXmlDownloadProps = {
    publicId: string;
};

export function KsefInvoiceXmlDownload({publicId}: KsefInvoiceXmlDownloadProps) {
    const client = useApolloClient();
    const [downloading, setDownloading] = useState(false);
    const [error, setError] = useState('');

    async function download() {
        setDownloading(true);
        setError('');
        try {
            const response = await client.query<DownloadKsefInvoiceXmlQuery>(
                    {query: DownloadKsefInvoiceXml, variables: {publicId}, fetchPolicy: 'no-cache'});
            const file = response.data?.ksefInvoiceXml;
            if (!file) {
                throw new Error('Brak pliku XML');
            }
            const bytes = Uint8Array.from(
                    atob(file.contentBase64),
                    character => character.charCodeAt(0));
            const url = URL.createObjectURL(
                    new Blob([bytes], {type: 'application/xml'}));
            const link = document.createElement('a');
            link.href = url;
            link.download = file.fileName;
            document.body.appendChild(link);
            link.click();
            link.remove();
            window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        } catch {
            setError('Nie udało się pobrać XML faktury. Spróbuj ponownie.');
        } finally {
            setDownloading(false);
        }
    }

    return (
        <Stack alignItems="flex-start" sx={{minWidth: 0}}>
            <Button disabled={downloading} onClick={() => void download()}>Pobierz XML</Button>
            {error && <Alert severity="error">{error}</Alert>}
        </Stack>
    );
}
