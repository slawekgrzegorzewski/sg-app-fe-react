import {useQuery} from '@apollo/client/react';
import {Box, Stack, Table, TableBody, TableCell, TableHead, TableRow, Typography} from '@mui/material';
import {GetKsefInvoiceLines, GetKsefInvoiceLinesQuery} from '../types';
import {ErrorDisplay, LoadingIndicator} from '../application/components/QueryState';

function displayAmount(value: string | null | undefined) {
    if (value == null) {
        return '—';
    }
    const [whole, fraction = ''] = value.split('.');
    return `${whole},${fraction.padEnd(2, '0')}`;
}

export function KsefInvoiceLinesPreview({publicId}: {publicId: string}) {
    const {data, loading, error, refetch} = useQuery<GetKsefInvoiceLinesQuery>(
            GetKsefInvoiceLines,
            {variables: {publicId}});
    if (loading && !data) {
        return <LoadingIndicator label="Ładowanie pozycji faktury..." />;
    }
    if (error) {
        return <ErrorDisplay error={error} onRetry={() => void refetch()} />;
    }
    const preview = data?.ksefInvoiceLines;
    if (!preview?.lines.length) {
        return <Typography variant="body2">Brak pozycji w XML faktury.</Typography>;
    }

    return (
        <Stack spacing={1}>
            <Box sx={{overflowX: 'auto'}}>
                <Table size="small" aria-label="Pozycje faktury">
                    <caption>
                        {preview.currency ? 'Kwoty w ' + preview.currency : 'Pozycje faktury'}
                    </caption>
                    <TableHead>
                        <TableRow>
                            <TableCell>Pozycja</TableCell>
                            <TableCell align="right">Netto</TableCell>
                            <TableCell align="right">VAT</TableCell>
                            <TableCell align="right">Brutto</TableCell>
                        </TableRow>
                    </TableHead>
                    <TableBody>
                        {preview.lines.map((line, index) => (
                            <TableRow key={index}>
                                <TableCell component="th" scope="row">
                                    {line.number || index + 1}. {line.name || 'Brak nazwy'}
                                    {line.beforeCorrection && (
                                        <Typography variant="caption" display="block">Przed korektą</Typography>
                                    )}
                                </TableCell>
                                <TableCell align="right">{displayAmount(line.net)}</TableCell>
                                <TableCell align="right">
                                    {displayAmount(line.vat)}{line.calculatedVat && ' *'}
                                </TableCell>
                                <TableCell align="right">{displayAmount(line.gross)}</TableCell>
                            </TableRow>
                        ))}
                    </TableBody>
                </Table>
            </Box>
            {preview.lines.some(line => line.calculatedVat) && (
                <Typography variant="caption" color="text.secondary">* VAT obliczony ze stawki pozycji.</Typography>
            )}
        </Stack>
    );
}
