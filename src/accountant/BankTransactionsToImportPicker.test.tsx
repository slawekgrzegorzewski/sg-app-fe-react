import {render, screen} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {Account, BankTransactionToImport, CurrencyInfo} from '../types';
import {BankTransactionsToImportPicker} from './BankTransactionsToImportPicker';

describe('BankTransactionsToImportPicker', () => {
    const currency: CurrencyInfo = {code: 'PLN', description: 'Polski złoty'};
    const account = {
        publicId: 'account-1',
        name: 'Konto główne',
        order: 1,
        visible: true,
        transactions: [],
        currentBalance: {amount: 1_000, currency},
        creditLimit: {amount: 0, currency},
    } as Account;
    const transaction = {
        id: 1,
        transactionPublicId: 'transaction-1',
        sourceAccountPublicId: account.publicId,
        destinationAccountPublicId: null,
        debit: 50,
        credit: 0,
        conversionRate: 1,
        description: 'Zakupy spożywcze',
        timeOfTransaction: '2026-08-10T12:00:00',
    } as BankTransactionToImport;

    it('shows transactions as selectable cards and exposes valid import actions', async () => {
        const user = userEvent.setup();
        const onClose = jest.fn();

        render(
            <BankTransactionsToImportPicker accounts={[account]} bankTransactions={[transaction]} onClose={onClose} />
        );

        expect(screen.getByRole('heading', {name: 'Import transakcji'})).toBeVisible();
        expect(screen.getByText('Wybrano: 0 z 1')).toBeVisible();
        expect(screen.queryByRole('button', {name: 'Utwórz wydatek'})).not.toBeInTheDocument();

        const transactionButton = screen.getByRole('button', {name: 'Transakcja Zakupy spożywcze'});
        await user.click(transactionButton);

        expect(transactionButton).toHaveAttribute('aria-pressed', 'true');
        expect(screen.getByText('Wybrano: 1 z 1')).toBeVisible();
        expect(screen.getByRole('button', {name: 'Własny import'})).toBeVisible();

        await user.click(screen.getByRole('button', {name: 'Utwórz wydatek'}));

        expect(onClose).toHaveBeenCalledWith({
            selectedBankTransactions: [transaction],
            importDecision: {
                importType: 'billingElement',
                data: expect.objectContaining({
                    billingElementType: 'Expense',
                    affectedAccountPublicId: account.publicId,
                    description: transaction.description,
                }),
            },
        });
    });

    it.each([
        [null, null],
        [account.publicId, null],
        [null, account.publicId],
        [account.publicId, account.publicId],
    ])('allows ignoring a zero transaction with accounts %s / %s', async (
            sourceAccountPublicId,
            destinationAccountPublicId) => {
        const user = userEvent.setup();
        const onClose = jest.fn();
        const zeroTransaction = {
            ...transaction,
            description: 'Openai: Openai',
            debit: 0,
            sourceAccountPublicId,
            destinationAccountPublicId,
        } as BankTransactionToImport;
        render(
                <BankTransactionsToImportPicker
                    accounts={[account]}
                    bankTransactions={[zeroTransaction]}
                    onClose={onClose}
                />);

        const transactionButton = screen.getByRole('button', {name: 'Transakcja Openai: Openai'});
        await user.click(transactionButton);

        expect(transactionButton).toHaveAttribute('aria-pressed', 'true');
        expect(screen.queryByRole('button', {name: 'Utwórz dochód'})).not.toBeInTheDocument();
        expect(screen.queryByRole('button', {name: 'Utwórz wydatek'})).not.toBeInTheDocument();
        expect(screen.queryByRole('button', {name: /transfer/i})).not.toBeInTheDocument();
        await user.click(screen.getByRole('button', {name: 'Ignoruj'}));
        expect(onClose).toHaveBeenCalledWith({
            selectedBankTransactions: [zeroTransaction],
            importDecision: {importType: 'mutuallyIgnore'},
        });

        await user.click(transactionButton);
        expect(screen.queryByRole('button', {name: 'Ignoruj'})).not.toBeInTheDocument();
    });

    it('does not allow ignoring a nonzero balance when a zero transaction is selected', async () => {
        const user = userEvent.setup();
        const zeroTransaction = {
            ...transaction,
            id: 2,
            description: 'Walidacja karty',
            sourceAccountPublicId: null,
            debit: 0,
        } as BankTransactionToImport;
        render(
                <BankTransactionsToImportPicker
                    accounts={[account]}
                    bankTransactions={[transaction, zeroTransaction]}
                    onClose={jest.fn()}
                />);
        await user.click(screen.getByRole('button', {name: 'Transakcja Walidacja karty'}));
        await user.click(screen.getByRole('button', {name: 'Transakcja Zakupy spożywcze'}));

        expect(screen.getByText('Wybrano: 2 z 2')).toBeVisible();
        expect(screen.queryByRole('button', {name: 'Ignoruj'})).not.toBeInTheDocument();
        expect(screen.queryByRole('button', {name: 'Anuluj wzajemnie'})).not.toBeInTheDocument();
        expect(screen.getByRole('button', {name: 'Utwórz wydatek'})).toBeVisible();
    });


    it('preserves mutual cancellation for balanced transactions including a zero transaction', async () => {
        const user = userEvent.setup();
        const onClose = jest.fn();
        const creditTransaction = {
            ...transaction,
            id: 2,
            description: 'Zwrot',
            sourceAccountPublicId: null,
            destinationAccountPublicId: account.publicId,
            debit: 0,
            credit: transaction.debit,
        } as BankTransactionToImport;
        const zeroTransaction = {
            ...transaction,
            id: 3,
            description: 'Walidacja',
            sourceAccountPublicId: null,
            debit: 0,
        } as BankTransactionToImport;
        render(
                <BankTransactionsToImportPicker
                    accounts={[account]}
                    bankTransactions={[transaction, creditTransaction, zeroTransaction]}
                    onClose={onClose}
                />);
        await user.click(screen.getByRole('button', {name: 'Transakcja Zakupy spożywcze'}));
        await user.click(screen.getByRole('button', {name: 'Transakcja Zwrot'}));
        expect(screen.getByRole('button', {name: 'Anuluj wzajemnie'})).toBeVisible();
        await user.click(screen.getByRole('button', {name: 'Transakcja Walidacja'}));
        await user.click(screen.getByRole('button', {name: 'Anuluj wzajemnie'}));
        expect(onClose).toHaveBeenCalledWith({
            selectedBankTransactions: [transaction, creditTransaction, zeroTransaction],
            importDecision: {importType: 'mutuallyIgnore'},
        });
    });

});
