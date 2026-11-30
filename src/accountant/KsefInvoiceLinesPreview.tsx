import {Alert, Box, Stack, Table, TableBody, TableCell, TableHead, TableRow, Typography} from '@mui/material';
import {GetKsefImportInvoicesQuery} from '../types';

function displayAmount(value: string | null | undefined) {
    if (value == null) {
        return '—';
    }
    const [whole, fraction = ''] = value.split('.');
    return `${whole},${fraction.padEnd(2, '0')}`;
}

type LinesPreview = GetKsefImportInvoicesQuery['ksefImportInvoices'][number]['linesPreview'];

export function KsefInvoiceLinesPreview({preview}: {preview: LinesPreview}) {
    if (preview == null) {
        return <Alert severity="warning">Nie udało się odczytać pozycji z XML faktury.</Alert>;
    }
    if (preview.lines.length === 0) {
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
