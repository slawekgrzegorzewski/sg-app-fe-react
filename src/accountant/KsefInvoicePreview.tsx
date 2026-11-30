import {useState} from 'react';
import {useQuery} from '@apollo/client/react';
import {Box, Button, Dialog, DialogContent, DialogTitle, IconButton} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import {GetKsefInvoiceHtml, GetKsefInvoiceHtmlQuery} from '../types';
import {ErrorDisplay, LoadingIndicator} from '../application/components/QueryState';

type KsefInvoicePreviewProps = {
    publicId: string;
    invoiceNumber: string;
};

function InvoiceHtml({publicId, invoiceNumber}: KsefInvoicePreviewProps) {
    const {data, loading, error, refetch} = useQuery<GetKsefInvoiceHtmlQuery>(
            GetKsefInvoiceHtml,
            {variables: {publicId}});
    if (loading && !data) {
        return <LoadingIndicator label="Ładowanie podglądu faktury KSeF..." />;
    }
    if (error) {
        return <ErrorDisplay error={error} onRetry={() => void refetch()} />;
    }
    if (!data) {
        return null;
    }
    return (
        <Box
            component="iframe"
            title={`Faktura KSeF ${invoiceNumber}`}
            srcDoc={data.ksefInvoiceHtml}
            sandbox=""
            referrerPolicy="no-referrer"
            sx={{border: 0, width: '100%', height: '100%', display: 'block', bgcolor: 'background.paper'}}
        />
    );
}

export function KsefInvoicePreview({publicId, invoiceNumber}: KsefInvoicePreviewProps) {
    const [open, setOpen] = useState(false);
    return (
        <>
            <Button onClick={() => setOpen(true)}>Podgląd faktury KSeF</Button>
            <Dialog
                open={open}
                onClose={() => setOpen(false)}
                fullWidth
                maxWidth="lg"
                aria-labelledby={`ksef-preview-${publicId}`}
                slotProps={{paper: {sx: {height: '92dvh', m: {xs: 1, sm: 3}, width: '100%'}}}}
            >
                <DialogTitle id={`ksef-preview-${publicId}`} sx={{pr: 7, overflowWrap: 'anywhere'}}>
                    Faktura KSeF: {invoiceNumber}
                </DialogTitle>
                <IconButton
                    aria-label="Zamknij podgląd faktury KSeF"
                    onClick={() => setOpen(false)}
                    sx={{position: 'absolute', right: 8, top: 8}}
                >
                    <CloseIcon />
                </IconButton>
                <DialogContent dividers sx={{p: 0, display: 'flex', flexDirection: 'column'}}>
                    {open && <InvoiceHtml publicId={publicId} invoiceNumber={invoiceNumber} />}
                </DialogContent>
            </Dialog>
        </>
    );
}
