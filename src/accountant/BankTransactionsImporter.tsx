import {ErrorDisplay} from '../application/components/QueryState';
import React, {JSX, useMemo, useState} from 'react';
import {useMutation, useQuery} from '@apollo/client/react';
import {
    Account,
    BankTransactionsToImport,
    BankTransactionsToImportQuery,
    BankTransactionToImport,
    BillingCategory,
    CreateExpense,
    CreateExpenseMutation,
    CreateIncome,
    CreateIncomeMutation,
    CreateTransfer,
    CreateTransferMutation,
    ImportBankTransactions,
    ImportBankTransactionsMutation,
    MutuallyCancel,
    MutuallyCancelMutation,
    PiggyBank,
} from '../types';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import {Dayjs} from 'dayjs';
import {BillingElementDTO, CreateBillingElementForm} from './CreateBillingElementForm';
import {CreateTransferForm, TransferDTO} from './CreateTransferForm';
import ConfirmationDialog from '../utils/dialogs/ConfirmationDialog';
import {
    BankTransactionsToImportPicker,
    isBillingElementToCreate,
    isCustomImport,
    isTransactionsToMutuallyCancel,
    isTransferToCreate,
} from './BankTransactionsToImportPicker';
import {CreateCustomImportForm} from './CreateCustomImportForm';
import {Dialog, DialogContent, DialogTitle, Stack, useMediaQuery} from '@mui/material';
import {almostFullHeightDialog} from '../utils/theme/utils';
import FileDownloadOutlinedIcon from '@mui/icons-material/FileDownloadOutlined';

export interface BankTransactionsImporterProps {
    onRefetch: () => Promise<void>;
}

function currencyOfAccount(accounts: Account[], accountPublicId: string): string {
    const account = accounts.find(candidate => candidate.publicId === accountPublicId);
    if (!account) {
        throw new Error(`Nie można zaimportować: konto ${accountPublicId} nie jest dostępne.`);
    }
    return account.currentBalance.currency.code;
}

function billingElementVariables(
    billingElement: BillingElementDTO,
    accounts: Account[],
    bankTransactionPublicIds: string[]
) {
    return {
        accountPublicId: billingElement.affectedAccountPublicId!,
        description: billingElement.description!,
        amount: billingElement.amount!,
        currency: currencyOfAccount(accounts, billingElement.affectedAccountPublicId!),
        categoryPublicId: billingElement.category!.publicId,
        date: billingElement.date!.format('YYYY-MM-DD'),
        piggyBankPublicId: billingElement.piggyBank?.publicId ?? null,
        bankTransactionPublicIds: bankTransactionPublicIds,
    };
}

export function BankTransactionsImporter({onRefetch}: BankTransactionsImporterProps): JSX.Element {
    const isTouchDevice = useMediaQuery('(pointer: coarse)');
    const {loading, error, data} = useQuery<BankTransactionsToImportQuery>(BankTransactionsToImport);
    const [showDialog, setShowDialog] = useState(false);
    const [selectedBankAccountTransactionsToImport, setSelectedBankAccountTransactionsToImport] = useState<
        BankTransactionToImport[]
    >([]);
    const [createExpenseMutation] = useMutation<CreateExpenseMutation>(CreateExpense);
    const [createIncomeMutation] = useMutation<CreateIncomeMutation>(CreateIncome);
    const [createTransferMutation] = useMutation<CreateTransferMutation>(CreateTransfer);
    const [mutuallyCancelMutation] = useMutation<MutuallyCancelMutation>(MutuallyCancel);
    const [importBankTransactionsMutation] = useMutation<ImportBankTransactionsMutation>(ImportBankTransactions);
    const [billingElementToCreate, setBillingElementToCreate] = useState<BillingElementDTO | null>(null);
    const [transferToCreate, setTransferToCreate] = useState<(TransferDTO & {possibleDays: Dayjs[]}) | null>(null);
    const [transactionsToMutuallyCancelPublicId, setTransactionsToMutuallyCancelPublicId] = useState<string[] | null>(
        null
    );
    const [transactionsToCustomImport, setTransactionsToCustomImport] = useState<BankTransactionToImport[] | null>(
        null
    );

    const mappedAccounts = useMemo(() => (data?.financeManagement.accounts as Account[]) ?? [], [data]);

    const reset = () => {
        setShowDialog(false);
        setBillingElementToCreate(null);
        setTransferToCreate(null);
        setTransactionsToMutuallyCancelPublicId(null);
        setTransactionsToCustomImport(null);
        setSelectedBankAccountTransactionsToImport([]);
    };

    const closeCustomImport = () => {
        setTransactionsToCustomImport(null);
    };

    const closeBillingElementForm = () => {
        setBillingElementToCreate(null);
    };

    const closeTransferForm = () => {
        setTransferToCreate(null);
    };

    function transactionsToImportButtonText(transactionsCount: number) {
        if (transactionsCount === 1) {
            return '1 transakcja do zaimportowania';
        }
        if (
            transactionsCount % 10 >= 2 &&
            transactionsCount % 10 <= 4 &&
            (transactionsCount % 100 < 12 || transactionsCount % 100 > 14)
        ) {
            return `${transactionsCount} transakcje do zaimportowania`;
        }
        return `${transactionsCount} transakcji do zaimportowania`;
    }

    if (error) {
        return <ErrorDisplay error={error} title={'Nie udało się sprawdzić transakcji do zaimportowania'} />;
    }
    if (loading || !data || data.bankTransactionsToImport.length <= 0) {
        return <></>;
    } else {
        if (!showDialog) {
            return (
                <Button
                    variant="outlined"
                    startIcon={<FileDownloadOutlinedIcon />}
                    sx={{alignSelf: 'center', mt: 2}}
                    onClick={() => setShowDialog(true)}
                >
                    {transactionsToImportButtonText(data.bankTransactionsToImport.length)}
                </Button>
            );
        } else if (showDialog) {
            if (
                !billingElementToCreate &&
                !transferToCreate &&
                !transactionsToMutuallyCancelPublicId &&
                !transactionsToCustomImport
            ) {
                return (
                    <BankTransactionsToImportPicker
                        accounts={mappedAccounts}
                        bankTransactions={data.bankTransactionsToImport as BankTransactionToImport[]}
                        onClose={pickOption => {
                            setSelectedBankAccountTransactionsToImport(pickOption?.selectedBankTransactions || []);
                            if (pickOption) {
                                if (isBillingElementToCreate(pickOption.importDecision)) {
                                    setBillingElementToCreate(pickOption.importDecision.data);
                                } else if (isTransferToCreate(pickOption.importDecision)) {
                                    setTransferToCreate(pickOption.importDecision.data);
                                } else if (isTransactionsToMutuallyCancel(pickOption.importDecision)) {
                                    setTransactionsToMutuallyCancelPublicId(
                                        pickOption.selectedBankTransactions.map(t => t.transactionPublicId)
                                    );
                                } else if (isCustomImport(pickOption.importDecision)) {
                                    setTransactionsToCustomImport(pickOption.selectedBankTransactions);
                                }
                            } else {
                                setShowDialog(false);
                            }
                        }}
                    />
                );
            } else if (billingElementToCreate) {
                return (
                    <Dialog open onClose={closeBillingElementForm} fullScreen={isTouchDevice} maxWidth="sm" fullWidth>
                        <DialogTitle>
                            <Typography variant="h4" component="span">
                                {billingElementToCreate.billingElementType === 'Income' ? 'Dochód' : 'Wydatek'}
                            </Typography>
                        </DialogTitle>
                        <DialogContent dividers>
                            <Stack sx={{width: '100%', maxWidth: 640, mx: 'auto'}}>
                                <CreateBillingElementForm
                                    accounts={mappedAccounts}
                                    billingCategories={data.financeManagement.billingCategories as BillingCategory[]}
                                    piggyBanks={data.financeManagement.piggyBanks as PiggyBank[]}
                                    billingElementToCreate={billingElementToCreate}
                                    onClose={billingElementDTO => {
                                        if (!billingElementDTO) closeBillingElementForm();
                                        else {
                                            const variables = {
                                                variables: billingElementVariables(
                                                    billingElementDTO,
                                                    mappedAccounts,
                                                    selectedBankAccountTransactionsToImport.map(
                                                        bankTransaction => bankTransaction.transactionPublicId
                                                    )
                                                ),
                                            };
                                            (billingElementDTO.billingElementType === 'Income'
                                                ? createIncomeMutation(variables)
                                                : createExpenseMutation(variables)
                                            ).then(() => {
                                                reset();
                                                onRefetch();
                                            });
                                        }
                                    }}
                                />
                            </Stack>
                        </DialogContent>
                    </Dialog>
                );
            } else if (transferToCreate) {
                return (
                    <Dialog open onClose={closeTransferForm} fullScreen={isTouchDevice} maxWidth="sm" fullWidth>
                        <DialogTitle>
                            <Typography variant="h4" component="span">
                                Transfer
                            </Typography>
                        </DialogTitle>
                        <DialogContent dividers>
                            <Stack sx={{width: '100%', maxWidth: 640, mx: 'auto'}}>
                                <CreateTransferForm
                                    accounts={mappedAccounts}
                                    transferToCreate={transferToCreate}
                                    onClose={transferToCreate => {
                                        if (!transferToCreate) closeTransferForm();
                                        else {
                                            const variables = {
                                                variables: {
                                                    fromAccountPublicId: transferToCreate.fromAccountPublicId!,
                                                    toAccountPublicId: transferToCreate.toAccountPublicId!,
                                                    fromAmount: transferToCreate.fromAmount!,
                                                    toAmount: transferToCreate.toAmount!,
                                                    description: transferToCreate.description!,
                                                    date: transferToCreate.day!.format('YYYY-MM-DD'),
                                                    bankTransactionPublicIds:
                                                        selectedBankAccountTransactionsToImport.map(
                                                            bankTransaction => bankTransaction.transactionPublicId!
                                                        ),
                                                },
                                            };
                                            createTransferMutation(variables).then(() => onRefetch());
                                        }
                                    }}
                                />
                            </Stack>
                        </DialogContent>
                    </Dialog>
                );
            } else if (transactionsToMutuallyCancelPublicId) {
                return (
                    <ConfirmationDialog
                        companionObject={transactionsToMutuallyCancelPublicId}
                        title={selectedBankAccountTransactionsToImport.every(
                                transaction => transaction.debit === 0 && transaction.credit === 0)
                                    ? 'Zignorować zaznaczone transakcje?'
                                    : 'Na pewno anulować wzajemnie zaznaczone transakcje?'}
                        message={selectedBankAccountTransactionsToImport.every(
                                transaction => transaction.debit === 0 && transaction.credit === 0)
                                    ? 'Transakcje zostaną rozliczone bez zmiany salda kont.'
                                    : 'Na pewno anulować wzajemnie zaznaczone transakcje?'}
                        open={true}
                        onConfirm={(entity: string[]) => {
                            const variables = {
                                variables: {
                                    transactionsPublicId: entity,
                                },
                            };
                            return mutuallyCancelMutation(variables).then(() => onRefetch());
                        }}
                        onCancel={() => {
                            reset();
                            return Promise.resolve();
                        }}
                    />
                );
            } else if (transactionsToCustomImport) {
                return (
                    <Dialog
                        open={true}
                        onClose={closeCustomImport}
                        fullScreen={isTouchDevice}
                        maxWidth={false}
                        sx={[
                            almostFullHeightDialog,
                            {
                                '& .MuiDialog-paper': {
                                    width: isTouchDevice ? '100%' : '960px',
                                    maxWidth: isTouchDevice ? '100%' : '960px',
                                },
                            },
                        ]}
                    >
                        <CreateCustomImportForm
                            accountsWithAssignedBankAccounts={mappedAccounts.filter(a => a.bankAccount)}
                            accountsWithoutAssignedBankAccounts={mappedAccounts.filter(a => !a.bankAccount)}
                            billingCategories={data.financeManagement.billingCategories as BillingCategory[]}
                            piggyBanks={data.financeManagement.piggyBanks as PiggyBank[]}
                            bankTransactions={transactionsToCustomImport}
                            onClose={customImportResult => {
                                if (!customImportResult) closeCustomImport();
                                else {
                                    const variables = {
                                        variables: {
                                            bankTransactionPublicIds: selectedBankAccountTransactionsToImport.map(
                                                bankTransaction => bankTransaction.transactionPublicId
                                            ),
                                            expenses: customImportResult.billingElements
                                                .filter(
                                                    billingElementToCreate =>
                                                        billingElementToCreate.billingElementType === 'Expense'
                                                )
                                                .map(billingElementToCreate =>
                                                    billingElementVariables(
                                                        billingElementToCreate,
                                                        mappedAccounts,
                                                        selectedBankAccountTransactionsToImport.map(
                                                            bankTransaction => bankTransaction.transactionPublicId
                                                        )
                                                    )
                                                ),
                                            incomes: customImportResult.billingElements
                                                .filter(
                                                    billingElementToCreate =>
                                                        billingElementToCreate.billingElementType === 'Income'
                                                )
                                                .map(billingElementToCreate =>
                                                    billingElementVariables(
                                                        billingElementToCreate,
                                                        mappedAccounts,
                                                        selectedBankAccountTransactionsToImport.map(
                                                            bankTransaction => bankTransaction.transactionPublicId
                                                        )
                                                    )
                                                ),
                                            transfers: customImportResult.transfers.map(transferToCreate => {
                                                return {
                                                    fromAccountPublicId: transferToCreate.fromAccountPublicId!,
                                                    toAccountPublicId: transferToCreate.toAccountPublicId!,
                                                    fromAmount: transferToCreate.fromAmount!,
                                                    toAmount: transferToCreate.toAmount!,
                                                    description: transferToCreate.description!,
                                                    date: transferToCreate.day!.format('YYYY-MM-DD'),
                                                    bankTransactionPublicIds:
                                                        selectedBankAccountTransactionsToImport.map(
                                                            bankTransaction => bankTransaction.transactionPublicId!
                                                        ),
                                                };
                                            }),
                                        },
                                    };
                                    importBankTransactionsMutation(variables).then(() => {
                                        reset();
                                        onRefetch();
                                    });
                                }
                            }}
                        />
                    </Dialog>
                );
            } else {
                return <Typography>WTF?</Typography>;
            }
        } else {
            return <Typography>WTF2?</Typography>;
        }
    }
}
