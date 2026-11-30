import {useEffect, useId, useRef, useState} from 'react';
import {useApolloClient, useMutation, useQuery} from '@apollo/client/react';
import {Accordion, AccordionDetails, AccordionSummary, Alert, Button, Checkbox, FormControlLabel, MenuItem, Stack, TextField, Typography} from '@mui/material';
import dayjs from 'dayjs';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import {
    ApproveKsefInvoice,
    CounterpartyKind,
    DeleteKsefConnection,
    DownloadKsefInvoiceXml,
    DownloadKsefInvoiceXmlQuery,
    GetKsefImportInvoices,
    GetKsefImportInvoicesQuery,
    GetKsefImports,
    GetKsefImportsQuery,
    KsefCounterparties,
    KsefCounterpartiesQuery,
    KsefEnvironment,
    KsefImportStatus,
    KsefInvoiceDirection,
    KsefInvoiceStatus,
    RejectKsefInvoice,
    RestoreKsefInvoice,
    SaveKsefConnection,
    StartKsefImport,
    StartKsefImportMutation,
} from '../types';
import {ErrorDisplay, LoadingIndicator} from '../application/components/QueryState';

import {KsefInvoiceLinesPreview} from './KsefInvoiceLinesPreview';
import {useCounterpartyConflict} from './settings/CounterpartyConflictDialog';

const statusLabels = {
    [KsefImportStatus.Pending]: 'Oczekuje',
    [KsefImportStatus.Running]: 'Pobieranie',
    [KsefImportStatus.Completed]: 'Zakończony',
    [KsefImportStatus.Failed]: 'Przerwany',
};

const invoiceStatusFilters = {
    pending: [KsefInvoiceStatus.Downloaded, KsefInvoiceStatus.ReviewRequired],
    imported: [KsefInvoiceStatus.Imported],
    rejected: [KsefInvoiceStatus.Rejected],
};

type InvoiceStatusFilter = keyof typeof invoiceStatusFilters;
type Invoice = GetKsefImportInvoicesQuery['ksefImportInvoices'][number];
type Counterparties = KsefCounterpartiesQuery['counterparties'];
type Decision = 'approve' | 'reject' | 'restore';

function availableCounterparties(
        invoice: Invoice,
        counterparties: Counterparties) {
    const kind = invoice.direction === KsefInvoiceDirection.Purchase
            ? CounterpartyKind.Supplier
            : CounterpartyKind.Client;
    return counterparties.filter(party => party.active && party.kind === kind);
}

function canApprove(invoice: Invoice) {
    return invoice.status === KsefInvoiceStatus.Downloaded && !!invoice.counterparty;
}

function canReject(invoice: Invoice) {
    return invoice.status === KsefInvoiceStatus.Downloaded || invoice.status === KsefInvoiceStatus.ReviewRequired;
}

type KsefInvoiceRowProps = {
    invoice: Invoice;
    counterparties: Counterparties;
    counterpartyPublicId: string;
    onCounterpartyChange: (publicId: string) => void;
    checked: boolean;
    onCheck: (checked: boolean) => void;
    onDecision: (decision: Decision) => Promise<void>;
    onDownload: (publicId: string) => Promise<void>;
    decisionPending: boolean;
    downloading: boolean;
    onCounterpartyRefresh: () => Promise<unknown>;
};

function KsefInvoiceRow({
    invoice,
    counterparties,
    counterpartyPublicId,
    onCounterpartyChange,
    checked,
    onCheck,
    onDecision,
    onDownload,
    decisionPending,
    downloading,
    onCounterpartyRefresh,
}: KsefInvoiceRowProps) {
    const [linesOpen, setLinesOpen] = useState(false);
    const conflict = useCounterpartyConflict();
    const linesId = useId();
    const preview = invoice.counterparty;
    const alternatives = availableCounterparties(invoice, counterparties);
    const suggestion = alternatives.find(party => party.publicId === preview?.suggestedPublicId);
    const selected = alternatives.find(party => party.publicId === counterpartyPublicId);
    const compared = selected ?? suggestion;
    const differences = preview && compared
            ? (['name', 'address', 'taxId'] as const).filter(field => preview[field].trim() !== compared[field].trim())
            : [];
    const pending = invoice.status === KsefInvoiceStatus.Downloaded;
    const review = invoice.status === KsefInvoiceStatus.ReviewRequired;

    async function reviewCounterparty() {
        if (!preview || !compared) {
            return;
        }
        const resolved = await conflict.review(
                compared,
                {
                    kind: compared.kind,
                    name: preview.name,
                    address: preview.address,
                    taxId: preview.taxId,
                    active: true,
                },
                true);
        if (resolved) {
            onCounterpartyChange(resolved.publicId);
            await onCounterpartyRefresh();
        }
    }

    return (
        <Stack
            spacing={1}
            sx={{
                overflowWrap: 'anywhere',
                border: 1,
                borderColor: 'divider',
                borderRadius: 1,
                bgcolor: 'background.paper',
                p: 2,
            }}
        >
            <Stack direction="row" gap={1} flexWrap="wrap" alignItems="center">
                {canReject(invoice)
                        ? (
                            <FormControlLabel
                                label={invoice.invoiceNumber}
                                control={
                                    <Checkbox
                                        checked={checked}
                                        disabled={decisionPending}
                                        onChange={(_, nextChecked) => onCheck(nextChecked)}
                                    />
                                }
                            />
                        )
                        : <Typography>{invoice.invoiceNumber}</Typography>}
                {pending && compared && differences.length > 0 && (
                    <Button
                        variant="text"
                        color="primary"
                        disabled={decisionPending || conflict.loading}
                        onClick={() => void reviewCounterparty()}
                        sx={{
                            ml: 'auto',
                            maxWidth: '100%',
                            textAlign: 'right',
                            justifyContent: 'flex-end',
                            textTransform: 'none',
                            bgcolor: 'transparent',
                            '&:hover': {bgcolor: 'transparent', textDecoration: 'underline'},
                        }}
                    >
                        Dane kontrahenta różnią się od bazy danych
                    </Button>
                )}
            </Stack>
            {conflict.dialog}
            <Typography variant="caption">{invoice.ksefNumber}</Typography>
            {pending && preview && (
                <>
                    <TextField
                        select
                        label="Dane kontrahenta"
                        slotProps={{
                            select: {displayEmpty: true},
                            inputLabel: {shrink: true},
                        }}
                        value={counterpartyPublicId}
                        onChange={event => onCounterpartyChange(event.target.value)}
                        disabled={decisionPending}
                    >
                        <MenuItem value="">Użyj danych z KSeF</MenuItem>
                        {counterpartyPublicId && !selected && (
                            <MenuItem value={counterpartyPublicId} disabled>Wybrany kontrahent jest niedostępny</MenuItem>
                        )}
                        {alternatives.map(party => (
                            <MenuItem key={party.publicId} value={party.publicId}>
                                {party.name}{party.taxId ? ' · ' + party.taxId : ''}
                            </MenuItem>
                        ))}
                    </TextField>
                    <Typography variant="body2">
                        Dane z KSeF: {[preview.name, preview.address, preview.taxId].filter(Boolean).join(' · ') || 'brak'}
                    </Typography>
                </>
            )}
            {review && <Alert severity="warning">{invoice.reviewReason}</Alert>}
            {invoice.status === KsefInvoiceStatus.Imported && (
                <Typography variant="body2">Dokument dostępny w dokumentach księgowych.</Typography>
            )}
            {invoice.status === KsefInvoiceStatus.Rejected && (
                <Typography variant="body2">Faktura odrzucona.</Typography>
            )}
            <Stack direction="row" gap={1} flexWrap="wrap">
                {pending && preview && (
                    <Button
                        variant="outlined"
                        disabled={decisionPending}
                        onClick={() => void onDecision('approve')}
                    >
                        Importuj do księgowości
                    </Button>
                )}
                {(pending || review) && (
                    <Button
                        color="error"
                        disabled={decisionPending}
                        onClick={() => void onDecision('reject')}
                    >
                        Odrzuć
                    </Button>
                )}
                {invoice.status === KsefInvoiceStatus.Rejected && (
                    <Button
                        disabled={decisionPending}
                        onClick={() => void onDecision('restore')}
                    >
                        Cofnij odrzucenie
                    </Button>
                )}
                <Button
                    aria-expanded={linesOpen}
                    aria-controls={linesId}
                    onClick={() => setLinesOpen(!linesOpen)}
                >
                    {linesOpen ? 'Ukryj pozycje' : 'Pokaż pozycje'}
                </Button>
                <Button disabled={downloading} onClick={() => void onDownload(invoice.publicId)}>
                    Pobierz XML
                </Button>
            </Stack>
            <div id={linesId} hidden={!linesOpen}>
                {linesOpen && <KsefInvoiceLinesPreview publicId={invoice.publicId} />}
            </div>
        </Stack>
    );
}

type KsefImportPanelProps = {
    month: string;
    onImported: () => Promise<unknown>;
};

export function KsefImportPanel({month, onImported}: KsefImportPanelProps) {
    const monthStart = `${month}-01`;
    const monthEnd = dayjs(monthStart).endOf('month').format('YYYY-MM-DD');
    const [dateFrom, setDateFrom] = useState(monthStart);
    const [dateTo, setDateTo] = useState(monthEnd);
    const today = new Date().toISOString().slice(0, 10);
    const effectiveDateTo = dateTo > today ? today : dateTo;

    useEffect(() => {
        setDateFrom(monthStart);
        setDateTo(monthEnd);
    }, [monthStart, monthEnd]);
    const [direction, setDirection] = useState(KsefInvoiceDirection.Purchase);
    const [selectedId, setSelectedId] = useState('all');
    const [page, setPage] = useState(0);
    const [statusFilter, setStatusFilter] = useState<InvoiceStatusFilter>('pending');
    const documentMonth = statusFilter === 'imported' ? monthStart : undefined;
    useEffect(() => {
        if (documentMonth) {
            setPage(0);
        }
    }, [documentMonth]);
    const [checkedInvoices, setCheckedInvoices] = useState(new Map<string, Invoice>());
    const [counterpartyChoices, setCounterpartyChoices] = useState<Record<string, string>>({});
    const [decisionPending, setDecisionPending] = useState(false);
    const [decisionResult, setDecisionResult] = useState('');
    const [message, setMessage] = useState('');
    const [downloadingId, setDownloadingId] = useState('');
    const [editing, setEditing] = useState(false);
    const [nip, setNip] = useState('');
    const [environment, setEnvironment] = useState(KsefEnvironment.Test);
    const [token, setToken] = useState('');
    const [saveConnection, saveState] = useMutation(SaveKsefConnection);
    const [deleteConnection, deleteState] = useMutation(DeleteKsefConnection);
    const client = useApolloClient();
    const {data, loading, error, refetch, startPolling, stopPolling} = useQuery<GetKsefImportsQuery>(
            GetKsefImports,
            {fetchPolicy: 'network-only'});
    const [startImport, startState] = useMutation<StartKsefImportMutation>(StartKsefImport);
    const [approveInvoice] = useMutation(ApproveKsefInvoice);
    const [rejectInvoice] = useMutation(RejectKsefInvoice);
    const [restoreInvoice] = useMutation(RestoreKsefInvoice);
    const catalogue = useQuery<KsefCounterpartiesQuery>(KsefCounterparties);
    const invoices = useQuery<GetKsefImportInvoicesQuery>(
            GetKsefImportInvoices,
            {
                variables: {
                    importPublicId: selectedId === 'all' ? null : selectedId,
                    page,
                    statuses: invoiceStatusFilters[statusFilter],
                    ...(documentMonth ? {documentMonth} : {}),
                },
                skip: !selectedId,
                fetchPolicy: 'network-only',
            });
    const catalogueEntries = catalogue.data?.counterparties ?? [];
    const visibleInvoices = invoices.data?.ksefImportInvoices ?? [];
    const invoiceGroups = new Map<string, Invoice[]>();
    for (const invoice of visibleInvoices) {
        const date = invoice.documentDate ?? '';
        const group = invoiceGroups.get(date) ?? [];
        group.push(invoice);
        invoiceGroups.set(date, group);
    }
    const selectableOnPage = visibleInvoices.filter(canReject);
    const selectedOnPage = selectableOnPage.filter(invoice => checkedInvoices.has(invoice.publicId)).length;
    const selectedInvoices = Array.from(checkedInvoices.values());
    const selectedForApproval = selectedInvoices.filter(canApprove);
    const decisionsDisabled = decisionPending || !!catalogue.loading;
    const runs = data?.ksefImports ?? [];
    const active = runs.some(run => run.status === KsefImportStatus.Pending || run.status === KsefImportStatus.Running);
    const observed = useRef(new Map<string, string>());
    const invoiceRefetch = invoices.refetch;
    const busy = startState.loading || active;

    useEffect(() => {
        if (active) {
            startPolling(3000);
        } else {
            stopPolling();
        }
        return stopPolling;
    }, [active, startPolling, stopPolling]);

    useEffect(() => {
        for (const run of data?.ksefImports ?? []) {
            const previous = observed.current.get(run.publicId);
            observed.current.set(run.publicId, run.status);
            if (previous && previous !== run.status
                    && (run.status === KsefImportStatus.Completed || run.status === KsefImportStatus.Failed)) {
                if (selectedId === run.publicId || selectedId === 'all') {
                    void invoiceRefetch().catch(() => setMessage('Odśwież wynik importu.'));
                }
            }
        }
    }, [data, selectedId, invoiceRefetch]);

    function editConnection() {
        setMessage('');
        setNip(data?.ksefConnection.nip ?? '');
        setEnvironment(data?.ksefConnection.environment ?? KsefEnvironment.Test);
        setToken('');
        setEditing(true);
    }

    async function save() {
        setMessage('');
        try {
            await saveConnection({variables: {nip, environment, token: token.trim()}});
            setToken('');
            setEditing(false);
            await refetch();
        } catch {
            setMessage('Nie udało się zapisać połączenia KSeF. Sprawdź dane i spróbuj ponownie.');
        }
    }

    async function remove() {
        setMessage('');
        try {
            await deleteConnection();
            setToken('');
            setEditing(false);
            await refetch();
        } catch {
            setMessage('Nie udało się usunąć połączenia KSeF. Spróbuj ponownie po zakończeniu importu.');
        }
    }

    async function start() {
        setMessage('');
        try {
            const response = await startImport({variables: {input: {dateFrom, dateTo: effectiveDateTo, direction}}});
            const run = response.data?.startKsefImport;
            if (run) {
                observed.current.set(run.publicId, run.status);
                setSelectedId(run.publicId);
                setCheckedInvoices(new Map());
                setPage(0);
            }
            await refetch();
        } catch (failure) {
            setMessage(failure instanceof Error ? failure.message : 'Nie udało się uruchomić importu.');
        }
    }

    async function refreshCounterparties() {
        try {
            await catalogue.refetch();
        } catch {
            setMessage('Nie udało się odświeżyć katalogu po scaleniu kontrahenta. Odśwież widok.');
        }
    }

    function chooseCounterparty(invoice: Invoice) {
        const chosen = counterpartyChoices[invoice.publicId];
        if (chosen !== undefined) {
            return chosen || undefined;
        }
        return availableCounterparties(invoice, catalogueEntries)
                .find(party => party.publicId === invoice.counterparty?.suggestedPublicId)?.publicId;
    }

    function checkInvoices(
            entries: Invoice[],
            checked: boolean) {
        setCheckedInvoices(previous => {
            const next = new Map(previous);
            for (const invoice of entries) {
                if (checked) {
                    next.set(invoice.publicId, invoice);
                } else {
                    next.delete(invoice.publicId);
                }
            }
            return next;
        });
    }

    async function decide(
            decision: Decision,
            entries: Invoice[],
            bulk = false) {
        setDecisionPending(true);
        setMessage('');
        setDecisionResult('');
        const succeeded: Invoice[] = [];
        const failures: string[] = [];
        try {
            for (const invoice of entries) {
                const publicId = invoice.publicId;
                try {
                    if (decision === 'approve') {
                        const counterpartyPublicId = chooseCounterparty(invoice);
                        await approveInvoice({variables: {publicId, counterpartyPublicId}});
                    } else if (decision === 'reject') {
                        await rejectInvoice({variables: {publicId}});
                    } else {
                        await restoreInvoice({variables: {publicId}});
                    }
                    succeeded.push(invoice);
                } catch (failure) {
                    const detail = failure instanceof Error ? failure.message : 'Nie udało się zapisać decyzji.';
                    failures.push(bulk ? `${invoice.invoiceNumber} · ${detail}` : detail);
                }
            }
            if (succeeded.length > 0) {
                checkInvoices(succeeded, false);
                if (decision === 'restore') {
                    setDecisionResult('Faktura wróciła do oczekujących na decyzję.');
                } else if (bulk) {
                    setDecisionResult(`${decision === 'approve' ? 'Zaimportowano' : 'Odrzucono'}: ${succeeded.length}.`);
                }
                try {
                    if (decision === 'approve') {
                        await Promise.all([invoices.refetch(), refetch(), onImported()]);
                    } else {
                        await invoices.refetch();
                    }
                } catch {
                    failures.push('Zapisano decyzje. Odśwież wyniki importu.');
                }
            }
            setMessage(failures.join('\n'));
        } finally {
            setDecisionPending(false);
        }
    }

    async function download(publicId: string) {
        setDownloadingId(publicId);
        setMessage('');
        try {
            const response = await client.query<DownloadKsefInvoiceXmlQuery>(
                    {query: DownloadKsefInvoiceXml, variables: {publicId}, fetchPolicy: 'no-cache'});
            const file = response.data?.ksefInvoiceXml;
            if (!file) {
                throw new Error('Brak pliku XML');
            }
            const bytes = Uint8Array.from(atob(file.contentBase64), character => character.charCodeAt(0));
            const url = URL.createObjectURL(new Blob([bytes], {type: 'application/xml'}));
            const link = document.createElement('a');
            link.href = url;
            link.download = file.fileName;
            document.body.appendChild(link);
            link.click();
            link.remove();
            window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        } catch {
            setMessage('Nie udało się pobrać XML faktury.');
        } finally {
            setDownloadingId('');
        }
    }

    return (
        <Accordion variant="outlined" disableGutters>
            <AccordionSummary expandIcon={<ExpandMoreIcon />} aria-controls="ksef-import-content" id="ksef-import-header">
                <Typography variant="h5" component="h2">Import z KSeF</Typography>
            </AccordionSummary>
            <AccordionDetails id="ksef-import-content">
            <Stack spacing={2}>
                {loading && !data && <LoadingIndicator label="Sprawdzanie dostępu do KSeF..." />}
                {error && <ErrorDisplay error={error} onRetry={() => void refetch()} />}
                {data && !editing && (
                    <Button disabled={busy} onClick={editConnection}>
                        {data.ksefConnection.configured ? 'Zmień połączenie KSeF' : 'Skonfiguruj połączenie KSeF'}
                    </Button>
                )}
                {editing && (
                    <Stack spacing={2}>
                        <TextField label="NIP firmy" value={nip} onChange={event => setNip(event.target.value)} />
                        <TextField
                            select
                            label="Środowisko KSeF"
                            value={environment}
                            onChange={event => setEnvironment(event.target.value as KsefEnvironment)}
                        >
                            <MenuItem value={KsefEnvironment.Test}>TEST</MenuItem>
                            <MenuItem value={KsefEnvironment.Demo}>DEMO</MenuItem>
                            <MenuItem value={KsefEnvironment.Production}>PRODUCTION</MenuItem>
                        </TextField>
                        <TextField
                            type="password"
                            label="Token KSeF tylko do odczytu (InvoiceRead)"
                            autoComplete="off"
                            value={token}
                            onChange={event => setToken(event.target.value)}
                        />
                        <Stack direction="row" gap={1} flexWrap="wrap">
                            <Button
                                variant="contained"
                                disabled={busy || saveState.loading || deleteState.loading
                                        || !/^[0-9]{10}$/.test(nip) || !token.trim()}
                                onClick={() => void save()}
                            >
                                Zapisz połączenie
                            </Button>
                            <Button
                                disabled={saveState.loading || deleteState.loading}
                                onClick={() => {
                                    setToken('');
                                    setEditing(false);
                                }}
                            >
                                Anuluj
                            </Button>
                            {data?.ksefConnection.configured && (
                                <Button
                                    color="error"
                                    disabled={busy || saveState.loading || deleteState.loading}
                                    onClick={() => {
                                        if (window.confirm('Usunąć wspólne połączenie KSeF dla tej domeny?')) {
                                            void remove();
                                        }
                                    }}
                                >
                                    Usuń połączenie
                                </Button>
                            )}
                        </Stack>
                    </Stack>
                )}
                {data?.ksefConnection.configured && (
                    <>
                        <Typography variant="body2">
                            NIP: {data.ksefConnection.nip} · Środowisko: {data.ksefConnection.environment === 'PRODUCTION' ? 'produkcyjne' : 'testowe (' + data.ksefConnection.environment + ')'}
                        </Typography>
                        {data.ksefConnection.environment !== 'PRODUCTION' && (
                            <Alert severity="warning">
                                Środowisko testowe. Importuj dane do osobnej domeny testowej.
                            </Alert>
                        )}
                        <Typography variant="body2" color="text.secondary">
                            Wybierz okres zapisania faktur w KSeF (do 100 dni). Data dokumentu pochodzi z faktury.
                            Po pobraniu wybierz faktury do importu. Ujęcie dokumentu w KPiR to osobna decyzja.
                            Jeśli koniec okresu jest w przyszłości, pobieramy faktury do dzisiaj.
                        </Typography>
                        <Stack direction={{xs: 'column', sm: 'row'}} gap={2}>
                            <TextField
                                id="ksef-date-from"
                                type="date"
                                label="Zapis w KSeF od"
                                value={dateFrom}
                                onChange={event => setDateFrom(event.target.value)}
                                slotProps={{inputLabel: {shrink: true}}}
                            />
                            <TextField
                                id="ksef-date-to"
                                type="date"
                                label="Zapis w KSeF do"
                                value={dateTo}
                                onChange={event => setDateTo(event.target.value)}
                                slotProps={{inputLabel: {shrink: true}}}
                            />
                            <TextField
                                id="ksef-direction"
                                select
                                label="Faktury"
                                value={direction}
                                onChange={event => setDirection(event.target.value as KsefInvoiceDirection)}
                                sx={{minWidth: 150}}
                            >
                                <MenuItem value={KsefInvoiceDirection.Purchase}>Zakupowe</MenuItem>
                                <MenuItem value={KsefInvoiceDirection.Sales}>Sprzedażowe</MenuItem>
                            </TextField>
                        </Stack>
                        <Button
                            variant="outlined"
                            disabled={decisionPending || busy || editing || !dateFrom || !dateTo || dateFrom > effectiveDateTo}
                            onClick={() => void start()}
                        >
                            {busy ? 'Import w toku' : 'Pobierz faktury z KSeF'}
                        </Button>
                    </>
                )}
                {message && <Alert severity="error" sx={{whiteSpace: 'pre-line'}}>{message}</Alert>}
                {decisionResult && <Alert severity="success">{decisionResult}</Alert>}
                {data && (
                    <TextField
                        id="ksef-import-history"
                        select
                        label="Wynik importu"
                        value={selectedId}
                        disabled={decisionPending}
                        onChange={event => {
                            setSelectedId(event.target.value);
                            setCheckedInvoices(new Map());
                            setPage(0);
                        }}
                    >
                        <MenuItem value="all">Wszystkie pobrane faktury</MenuItem>
                        {runs.map(run => (
                            <MenuItem key={run.publicId} value={run.publicId}>
                                {dayjs(run.createdAt).format('DD.MM.YYYY HH:mm')} · {run.direction === KsefInvoiceDirection.Purchase
                                        ? 'Zakupy' : 'Sprzedaż'} · {statusLabels[run.status]}
                            </MenuItem>
                        ))}
                    </TextField>
                )}
                {runs.filter(run => run.publicId === selectedId).map(run => (
                    <Stack key={run.publicId} spacing={1} aria-live="polite">
                        <Typography variant="body2">
                            {statusLabels[run.status]} · Nowe dokumenty: {run.importedCount} · Pominięte duplikaty: {run.duplicateCount}
                            {' · '}Do sprawdzenia: {run.reviewCount}
                        </Typography>
                        {run.errorMessage && <Alert severity="error">{run.errorMessage}</Alert>}
                        {run.effectiveTo && (
                            <Typography variant="caption">
                                Zakres danych KSeF do: {dayjs(run.effectiveTo).format('DD.MM.YYYY HH:mm:ss')}.
                                Aby pobrać najnowsze faktury, ponów import tego okresu.
                            </Typography>
                        )}
                    </Stack>
                ))}
                <TextField
                    id="ksef-invoice-status-filter"
                    select
                    label="Status faktury"
                    value={statusFilter}
                    disabled={decisionPending}
                    onChange={event => {
                        setStatusFilter(event.target.value as InvoiceStatusFilter);
                        setCheckedInvoices(new Map());
                        setPage(0);
                    }}
                >
                    <MenuItem value="pending">Oczekujące na decyzję</MenuItem>
                    <MenuItem value="imported">Zaimportowane</MenuItem>
                    <MenuItem value="rejected">Odrzucone</MenuItem>
                </TextField>
                {!invoices.loading && invoices.data && visibleInvoices.length === 0 && (
                    <Typography variant="body2" color="text.secondary">Brak faktur o wybranym statusie.</Typography>
                )}
                {invoices.loading && <LoadingIndicator label="Ładowanie wyniku importu..." />}
                {invoices.error && <ErrorDisplay error={invoices.error} onRetry={() => void invoices.refetch()} />}
                {catalogue.error && <ErrorDisplay error={catalogue.error} onRetry={() => void catalogue.refetch()} />}
                {(selectableOnPage.length > 0 || selectedInvoices.length > 0) && (
                    <Stack direction="row" gap={1} flexWrap="wrap" alignItems="center">
                        {selectableOnPage.length > 0 && (
                            <FormControlLabel
                                label="Zaznacz wszystkie na stronie"
                                control={
                                    <Checkbox
                                        checked={selectedOnPage === selectableOnPage.length}
                                        indeterminate={selectedOnPage > 0 && selectedOnPage < selectableOnPage.length}
                                        disabled={decisionsDisabled}
                                        onChange={(_, checked) => checkInvoices(selectableOnPage, checked)}
                                    />
                                }
                            />
                        )}
                        {selectedInvoices.length > 0 && (
                            <>
                                <Typography variant="body2">Zaznaczone: {selectedInvoices.length}</Typography>
                                <Button
                                    variant="outlined"
                                    disabled={decisionsDisabled || selectedForApproval.length === 0}
                                    onClick={() => void decide('approve', selectedForApproval, true)}
                                >
                                    Importuj zaznaczone ({selectedForApproval.length})
                                </Button>
                                <Button
                                    color="error"
                                    disabled={decisionsDisabled}
                                    onClick={() => void decide('reject', selectedInvoices, true)}
                                >
                                    Odrzuć zaznaczone ({selectedInvoices.length})
                                </Button>
                            </>
                        )}
                    </Stack>
                )}
                <Stack spacing={2}>
                    {Array.from(invoiceGroups).map(([date, group]) => (
                        <Stack key={date} spacing={1} component="section" aria-label={date || 'Brak daty'}>
                            <Typography component="h3" variant="h6" fontWeight={700}>
                                {date ? dayjs(date).format('DD.MM.YYYY') : 'Brak daty'}
                            </Typography>
                            {group.map(invoice => (
                                <KsefInvoiceRow
                                    key={invoice.publicId}
                                    invoice={invoice}
                                    counterparties={catalogueEntries}
                                    counterpartyPublicId={chooseCounterparty(invoice) ?? ''}
                                    onCounterpartyChange={publicId => setCounterpartyChoices(previous => ({
                                        ...previous,
                                        [invoice.publicId]: publicId,
                                    }))}
                                    checked={checkedInvoices.has(invoice.publicId)}
                                    onCheck={checked => checkInvoices([invoice], checked)}
                                    onDecision={decision => decide(decision, [invoice])}
                                    onDownload={download}
                                    decisionPending={decisionsDisabled}
                                    downloading={!!downloadingId}
                                    onCounterpartyRefresh={refreshCounterparties}
                                />
                            ))}
                        </Stack>
                    ))}
                </Stack>
                {selectedId && (
                    <Stack direction="row" gap={1}>
                        <Button disabled={decisionPending || page === 0 || invoices.loading} onClick={() => setPage(page - 1)}>Poprzednie</Button>
                        <Button
                            disabled={decisionPending || invoices.loading || visibleInvoices.length < 50}
                            onClick={() => setPage(page + 1)}
                        >
                            Następne
                        </Button>
                        <Button disabled={decisionPending} onClick={() => void invoices.refetch()}>Odśwież wynik</Button>
                    </Stack>
                )}
            </Stack>
            </AccordionDetails>
        </Accordion>
    );
}
