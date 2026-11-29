import {useMutation, useQuery} from '@apollo/client/react';
import {act, fireEvent, render, screen, waitFor, within} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {deriveCubingScramble, validateCubingScramble} from './cubing-api';
import {generateCubingScramble} from './cubing-scramble';
import {averageCubeTime, CubesMainPage} from './CubesMainPage';
import {useIsTouchDevice} from '../utils/use-is-touch-screen';
import {Subject} from 'rxjs';
import {connectSmartCube, SmartCubeEvent} from 'smartcube-web-bluetooth';
import {SOLVED_CUBE} from './smart-cube-state';

jest.mock('smartcube-web-bluetooth', () => ({connectSmartCube: jest.fn()}));

jest.mock('@apollo/client/react', () => ({
    useMutation: jest.fn(),
    useQuery: jest.fn(),
}));

jest.mock('./cubing-scramble', () => ({
    generateCubingScramble: jest.fn(),
}));

jest.mock('./cubing-api', () => ({
    validateCubingScramble: jest.fn(),
    deriveCubingScramble: jest.fn(),
}));

jest.mock('./CubingVisualizer', () => ({
    CubingVisualizer: ({cubeType, scramble}: { cubeType: string; scramble: string }) => {
        const React = require('react');
        return React.createElement('div', {'data-testid': 'cubing-visualizer', 'data-cube-type': cubeType}, scramble);
    },
}));

jest.mock('../utils/use-wake-lock', () => ({
    useWakeLock: () => [false, jest.fn(), jest.fn()],
}));

jest.mock('../utils/use-is-touch-screen', () => ({
    useIsTouchDevice: jest.fn(),
}));

jest.mock('./StopWatch', () => {
    const React = require('react');
    return {
        StopWatch: ({startTrigger, stopTrigger, resetTrigger, inspectionMode, sx}: any) => {
            React.useEffect(() => {
                if (startTrigger) {
                    startTrigger.current = (elapsedTime = 0) => {
                        if (stopTrigger) {
                            stopTrigger.current = () => elapsedTime + 4_321;
                        }
                    };
                }
                if (stopTrigger && !startTrigger) {
                    stopTrigger.current = () => 4_321;
                }
                if (resetTrigger) {
                    resetTrigger.current = jest.fn();
                }
            });
            return (
                <div
                    role="timer"
                    data-testid="stopwatch"
                    data-inspection-mode={inspectionMode}
                    data-color={sx?.color}
                />
            );
        },
    };
});

const useQueryMock = useQuery as unknown as jest.Mock;
const useMutationMock = useMutation as unknown as jest.Mock;
const generateCubingScrambleMock = generateCubingScramble as jest.Mock;
const validateCubingScrambleMock = validateCubingScramble as jest.Mock;
const useIsTouchDeviceMock = useIsTouchDevice as jest.Mock;

describe('CubesMainPage', () => {
    const storeCubeResult = jest.fn().mockResolvedValue(undefined);
    const refetch = jest.fn().mockResolvedValue(undefined);
    const scrollIntoView = jest.fn();

    beforeEach(() => {
        jest.clearAllMocks();
        Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
            configurable: true,
            value: scrollIntoView,
        });
        storeCubeResult.mockResolvedValue(undefined);
        refetch.mockResolvedValue(undefined);
        useQueryMock.mockReturnValue({
            data: {
                cubeResults: {
                    todayStats: {min: 8_765, numberOfTries: 2},
                    todayResults: [
                        {timeInMillis: 9_876, date: '2026-08-13T12:20:00'},
                        {timeInMillis: 8_765, date: '2026-08-13T12:30:00'},
                    ],
                },
            },
            refetch,
        });
        useMutationMock.mockReturnValue([storeCubeResult]);
        generateCubingScrambleMock.mockResolvedValue("R U R'");
        validateCubingScrambleMock.mockResolvedValue(undefined);
        (deriveCubingScramble as jest.Mock).mockResolvedValue('R');
        useIsTouchDeviceMock.mockReturnValue(false);
    });

    async function confirmMixedCube(events: Subject<SmartCubeEvent>) {
        render(<CubesMainPage/>);
        fireEvent.click(screen.getByRole('button', {name: 'Połącz smart kostkę'}));
        await screen.findByText('Oczekiwanie na stan kostki…');
        act(() => events.next({type: 'FACELETS', facelets: SOLVED_CUBE, timestamp: 0}));
        const move = (value: string) => act(() => events.next({
            type: 'MOVE',
            move: value,
            face: 0,
            direction: 0,
            localTimestamp: 0,
            cubeTimestamp: 0,
            timestamp: 0
        }));
        move('F');
        move('R');
        fireEvent.keyDown(document, {code: 'Space'});
        fireEvent.keyUp(document, {code: 'Space'});
        await act(async () => {
            await Promise.resolve();
        });
        return move;
    }

    async function confirmCubeWithPendingSolver() {
        const events = new Subject<SmartCubeEvent>();
        (connectSmartCube as jest.Mock).mockResolvedValue({
            deviceName: 'GAN', events$: events, capabilities: {facelets: true},
            sendCommand: jest.fn(), disconnect: jest.fn(),
        });
        let resolve: (value: string) => void = () => {
        };
        (deriveCubingScramble as jest.Mock).mockReturnValue(new Promise<string>(done => {
            resolve = done;
        }));
        const move = await confirmMixedCube(events);
        return {move, resolve};
    }

    it('uruchamia i zapisuje pomiar przyciskami bez klawiatury', async () => {
        render(<CubesMainPage/>);
        fireEvent.click(screen.getByRole('button', {name: 'Rozpocznij inspekcję'}));
        expect(screen.getByText('Inspekcja')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', {name: 'Rozpocznij układanie'}));
        expect(screen.getByText('Układanie')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', {name: 'Zatrzymaj pomiar'}));
        fireEvent.click(screen.getByRole('button', {name: 'Zapisz wynik'}));
        await waitFor(() => expect(storeCubeResult).toHaveBeenCalledWith(
            expect.objectContaining({variables: expect.objectContaining({timeInMillis: 4_321})})));
    });

    it('loads results and a visualizer for the selected cube type', async () => {
        const user = userEvent.setup();
        render(<CubesMainPage/>);

        expect(
            within(screen.getByRole('group', {name: 'Najlepszy wynik'})).getByRole('heading', {
                name: '00:08.765',
            })
        ).toBeVisible();
        expect(
            within(screen.getByRole('group', {name: 'Średnia'})).getByRole('heading', {
                name: '00:09.321',
            })
        ).toBeVisible();
        expect(useQueryMock.mock.calls.at(-1)[1].variables).toEqual({cubeType: 'THREE'});
        expect(screen.getByTestId('cubing-visualizer')).toHaveAttribute('data-cube-type', 'THREE');
        const recentResultsTable = screen.getByRole('table', {name: 'Ostatnie wyniki kostki'});
        expect(within(recentResultsTable).getAllByRole('row')).toHaveLength(3);
        expect(within(recentResultsTable).getByText('00:08.765')).toBeInTheDocument();
        expect(within(recentResultsTable).getByText('00:09.876')).toBeInTheDocument();
        expect(within(recentResultsTable).getByText('Godzina')).toBeInTheDocument();
        expect(within(recentResultsTable).getAllByRole('row')[1]).toHaveTextContent('12:30');
        expect(within(recentResultsTable).getAllByRole('row')[1]).not.toHaveTextContent('2026-08-13');

        await user.click(screen.getByRole('button', {name: /^Kostka /}));
        await user.click(screen.getByRole('button', {name: '4×4'}));
        await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

        await waitFor(() => expect(useQueryMock.mock.calls.at(-1)[1].variables).toEqual({cubeType: 'FOUR'}));
        expect(screen.getByTestId('cubing-visualizer')).toHaveAttribute('data-cube-type', 'FOUR');

        await user.click(screen.getByRole('button', {name: /^Kostka /}));
        await user.click(screen.getByRole('button', {name: 'Megaminx'}));
        await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

        await waitFor(() => expect(useQueryMock.mock.calls.at(-1)[1].variables).toEqual({cubeType: 'MEGAMINX'}));
        expect(screen.getByTestId('cubing-visualizer')).toHaveAttribute('data-cube-type', 'MEGAMINX');
        expect(screen.getByRole('button', {name: 'Scramble'})).toBeEnabled();
    });

    it('otwiera wybór klawiaturą i zamyka dialog bez zmiany kostki oraz uruchomienia stopera', async () => {
        const user = userEvent.setup();
        render(<CubesMainPage/>);
        const heading = screen.getByRole('button', {name: 'Kostka 3×3'});
        act(() => heading.focus());
        await user.keyboard(' ');
        const dialog = screen.getByRole('dialog', {name: 'Wybierz rodzaj kostki'});
        expect(within(dialog).getByRole('button', {name: '3×3'})).toHaveAttribute('aria-pressed', 'true');
        expect(within(dialog).getByRole('button', {name: '4×4'})).toHaveAttribute('aria-pressed', 'false');
        fireEvent.keyDown(document, {code: 'Space'});
        fireEvent.keyUp(document, {code: 'Space'});
        expect(screen.queryByText('Inspekcja')).not.toBeInTheDocument();
        await user.keyboard('{Escape}');
        await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
        expect(heading).toHaveFocus();
        for (const name of ['Zamknij', 'Anuluj']) {
            await user.click(heading);
            await user.click(screen.getByRole('button', {name}));
            await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
            expect(heading).toHaveTextContent('Kostka 3×3');
        }
        expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
        expect(screen.queryByText('Inspekcja')).not.toBeInTheDocument();
    });

    it('shows a friendly empty state when there are no recent results', () => {
        useQueryMock.mockReturnValue({
            data: {
                cubeResults: {todayStats: {min: null, numberOfTries: 0}, todayResults: []},
            },
            refetch,
        });

        render(<CubesMainPage/>);

        expect(screen.getByText('Brak zapisanych wyników.')).toBeInTheDocument();
        expect(screen.queryByRole('table', {name: 'Ostatnie wyniki kostki'})).not.toBeInTheDocument();
    });

    it('pokazuje po 10 wyników na stronie', async () => {
        const user = userEvent.setup();
        useQueryMock.mockReturnValue({
            data: {
                cubeResults: {
                    todayStats: {min: 1, numberOfTries: 21},
                    todayResults: Array.from({length: 21}, (_, index) => ({
                        timeInMillis: index + 1,
                        date: `2026-08-${String(index + 1).padStart(2, '0')}T12:00:00`,
                    })),
                },
            },
            refetch,
        });

        render(<CubesMainPage/>);

        const recentResultsTable = screen.getByRole('table', {name: 'Ostatnie wyniki kostki'});
        expect(within(recentResultsTable).getAllByRole('row')).toHaveLength(11);
        expect(screen.getByText('1–10 z 21')).toBeInTheDocument();

        await user.click(screen.getByRole('button', {name: 'Następna strona'}));

        expect(within(recentResultsTable).getAllByRole('row')).toHaveLength(11);
        expect(screen.getByText('11–20 z 21')).toBeInTheDocument();
        expect(within(recentResultsTable).getByText('00:00.011')).toBeInTheDocument();
    });

    it('calculates the average solve time from today’s results', () => {
        expect(averageCubeTime([{timeInMillis: 1_000}, {timeInMillis: 2_500}])).toBe(1_750);
        expect(averageCubeTime([])).toBeNull();
    });

    it('generates a cubing.js scramble for newly supported puzzle types', async () => {
        const user = userEvent.setup();
        generateCubingScrambleMock.mockResolvedValue('(1, 0) / (-3, 2)');
        render(<CubesMainPage/>);

        await user.click(screen.getByRole('button', {name: /^Kostka /}));
        await user.click(screen.getByRole('button', {name: 'Square-1'}));
        await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
        await user.click(screen.getByRole('button', {name: 'Scramble'}));

        await waitFor(() => expect(generateCubingScrambleMock).toHaveBeenCalledWith('SQUARE_1'));
        expect(await screen.findByRole('textbox', {name: 'Scramble'})).toHaveValue('(1, 0) / (-3, 2)');
        expect(screen.getByTestId('cubing-visualizer')).toHaveAttribute('data-cube-type', 'SQUARE_1');
        await waitFor(() => expect(screen.getByTestId('cubing-visualizer')).toHaveTextContent('(1, 0) / (-3, 2)'));
    });

    it('allows editing the scramble without triggering keyboard shortcuts', async () => {
        const user = userEvent.setup();
        render(<CubesMainPage/>);

        const scrambleField = screen.getByRole('textbox', {name: 'Scramble'});
        await user.type(scrambleField, 'S R U');

        expect(scrambleField).toHaveValue('S R U');
        await waitFor(() => expect(screen.getByTestId('cubing-visualizer')).toHaveTextContent('S R U'));
        expect(validateCubingScrambleMock).toHaveBeenLastCalledWith('3x3x3', 'S R U');
        expect(screen.getByText('Scramble jest poprawny.')).toBeInTheDocument();
        expect(generateCubingScrambleMock).not.toHaveBeenCalled();
        expect(screen.getByText('Gotowe')).toBeInTheDocument();
    });

    it('marks an invalid scramble and keeps the last valid visualization', async () => {
        const user = userEvent.setup();
        validateCubingScrambleMock.mockImplementation((_puzzleId, value) =>
            value.includes('X') ? Promise.reject(new Error('Invalid move: X')) : Promise.resolve()
        );
        render(<CubesMainPage/>);

        const scrambleField = screen.getByRole('textbox', {name: 'Scramble'});
        await user.type(scrambleField, 'R U');
        await waitFor(() => expect(screen.getByTestId('cubing-visualizer')).toHaveTextContent('R U'));

        await user.type(scrambleField, ' X');

        expect(await screen.findByText('Niepoprawny scramble: Invalid move: X')).toBeInTheDocument();
        expect(scrambleField).toHaveAttribute('aria-invalid', 'true');
        expect(screen.getByTestId('cubing-visualizer')).toHaveTextContent('R U');
        expect(screen.getByTestId('cubing-visualizer')).not.toHaveTextContent('X');
    });

    it('records a solve with the selected cube type', async () => {
        const user = userEvent.setup();
        render(<CubesMainPage/>);

        await user.click(screen.getByRole('button', {name: /^Kostka /}));
        await user.click(screen.getByRole('button', {name: '4×4'}));
        await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

        fireEvent.keyDown(document, {code: 'Space'});
        await screen.findByText('Inspekcja');
        expect(screen.getByTestId('stopwatch')).toHaveAttribute('data-inspection-mode', 'countdown');
        expect(screen.getByTestId('stopwatch')).toHaveAttribute('data-color', 'success.main');
        fireEvent.keyUp(document, {code: 'Space'});
        await screen.findByText('Układanie');
        expect(screen.getByTestId('stopwatch')).not.toHaveAttribute('data-inspection-mode');
        expect(screen.getByTestId('stopwatch')).toHaveAttribute('data-color', 'text.primary');
        fireEvent.keyDown(document, {code: 'Space'});
        await screen.findByText('Gotowe');

        expect(screen.getByRole('button', {name: /^Kostka /})).toBeDisabled();

        fireEvent.keyUp(document, {code: 'Space'});
        fireEvent.keyDown(document, {code: 'Space'});
        fireEvent.keyDown(document, {code: 'Space', repeat: true});
        expect(screen.getByText('Układanie')).toBeInTheDocument();
        fireEvent.keyUp(document, {code: 'Space'});
        fireEvent.keyDown(document, {code: 'Space'});
        expect(screen.getByText('Gotowe')).toBeInTheDocument();

        fireEvent.keyDown(document, {code: 'Enter'});

        await waitFor(() =>
            expect(storeCubeResult).toHaveBeenCalledWith({
                variables: expect.objectContaining({
                    cubeType: 'FOUR',
                    timeInMillis: 8_642,
                }),
            })
        );
    });

    it('shows a touch target that starts the stopwatch on mobile', async () => {
        useIsTouchDeviceMock.mockReturnValue(true);

        render(<CubesMainPage/>);

        const touchTarget = screen.getByRole('button', {name: 'Dotknij i przytrzymaj, aby rozpocząć'});
        expect(touchTarget).toBeVisible();

        fireEvent.touchStart(touchTarget);
        expect(await screen.findByText('Inspekcja')).toBeInTheDocument();
        const inspectionTarget = screen.getByRole('button', {name: 'Puść, aby uruchomić stoper'});
        expect(within(inspectionTarget).getByTestId('stopwatch')).toHaveAttribute('data-inspection-mode', 'countdown');
        expect(within(inspectionTarget).getByTestId('stopwatch')).toHaveAttribute('data-color', 'success.main');

        fireEvent.touchEnd(inspectionTarget);
        expect(await screen.findByText('Układanie')).toBeInTheDocument();

        fireEvent.touchStart(screen.getByRole('dialog'));
        expect(await screen.findByText('Gotowe')).toBeInTheDocument();

        fireEvent.click(await screen.findByRole('button', {name: 'Kontynuuj'}));
        expect(screen.getByText('Układanie')).toBeInTheDocument();
        fireEvent.touchStart(screen.getByRole('dialog'));
        expect(await screen.findByRole('timer', {name: '00:08.642'})).toBeInTheDocument();

        const saveButton = await screen.findByRole('button', {name: 'Zapisz wynik'});
        const discardButton = await screen.findByRole('button', {name: 'Odrzuć wynik'});
        expect(saveButton).toHaveClass('MuiButton-colorSuccess');
        expect(discardButton).toHaveClass('MuiButton-colorError');
        expect(saveButton).toHaveStyle({minHeight: '144px'});
        expect(discardButton).toHaveStyle({minHeight: '144px'});
        await waitFor(() =>
            expect(scrollIntoView).toHaveBeenCalledWith({
                behavior: 'smooth',
                block: 'end',
            })
        );
    });

    it('confirms the connected cube scramble with space without starting the manual stopwatch', async () => {
        const events = new Subject<SmartCubeEvent>();
        (connectSmartCube as jest.Mock).mockResolvedValue({
            deviceName: 'GAN', events$: events, capabilities: {facelets: true},
            sendCommand: jest.fn(), disconnect: jest.fn(),
        });
        render(<CubesMainPage/>);
        const connectButton = screen.getByRole('button', {name: 'Połącz smart kostkę'});
        fireEvent.click(connectButton);
        await screen.findByText('Oczekiwanie na stan kostki…');
        expect(screen.queryByRole('button', {name: 'Scramble gotowy — rozpocznij inspekcję'})).not.toBeInTheDocument();
        act(() => events.next({type: 'FACELETS', facelets: SOLVED_CUBE, timestamp: 0}));
        fireEvent.keyDown(document, {code: 'Space'});
        fireEvent.keyUp(document, {code: 'Space'});
        expect(screen.getByText('Gotowe')).toBeInTheDocument();
        act(() => events.next({
            type: 'MOVE',
            move: 'R',
            face: 0,
            direction: 0,
            localTimestamp: 0,
            cubeTimestamp: 0,
            timestamp: 0
        }));
        expect(screen.getByText(/Naciśnij spację/)).toBeInTheDocument();
        const scrambleField = screen.getByRole('textbox', {name: 'Scramble'});
        fireEvent.keyDown(scrambleField, {code: 'Space'});
        fireEvent.keyUp(scrambleField, {code: 'Space'});
        expect(screen.getByText('Gotowe')).toBeInTheDocument();
        await act(async () => {
            connectButton.focus();
        });
        expect(fireEvent.keyDown(connectButton, {code: 'Space', cancelable: true})).toBe(false);
        fireEvent.keyDown(connectButton, {code: 'Space', repeat: true});
        expect(fireEvent.keyUp(connectButton, {code: 'Space', cancelable: true})).toBe(false);
        expect(screen.getByText('Inspekcja')).toBeInTheDocument();
        expect(screen.queryByText('SOLVING')).not.toBeInTheDocument();
        await waitFor(() => expect(screen.getByRole('textbox', {name: 'Scramble'})).toHaveValue('R'));
        act(() => events.next({
            type: 'MOVE',
            move: "R'",
            face: 0,
            direction: 1,
            localTimestamp: 0,
            cubeTimestamp: 0,
            timestamp: 0
        }));
        expect(screen.getByText('Gotowe')).toBeInTheDocument();
    });

    it('po zatwierdzeniu wpisuje scramble i zapisuje go z wynikiem nawet po wolnych obliczeniach', async () => {
        const {move, resolve} = await confirmCubeWithPendingSolver();
        expect(screen.getByText('Wyznaczanie scramble’a ze stanu kostki…')).toBeInTheDocument();
        expect(screen.queryByRole('button', {name: 'Wyznacz scramble ze stanu kostki'})).not.toBeInTheDocument();
        move("R'");
        move("F'");
        fireEvent.keyDown(document, {code: 'Enter'});
        expect(storeCubeResult).not.toHaveBeenCalled();
        await act(async () => {
            resolve('F R');
        });
        await waitFor(() => expect(storeCubeResult).toHaveBeenCalledWith({variables: expect.objectContaining({scramble: 'F R'})}));
    });

    it('nie zapisuje błędnego scramble’a po awarii solvera i pozwala wpisać go ręcznie', async () => {
        const events = new Subject<SmartCubeEvent>();
        (connectSmartCube as jest.Mock).mockResolvedValue({
            deviceName: 'GAN', events$: events, capabilities: {facelets: true},
            sendCommand: jest.fn(), disconnect: jest.fn(),
        });
        (deriveCubingScramble as jest.Mock).mockRejectedValue(new Error('Błąd solvera'));
        const move = await confirmMixedCube(events);
        expect(await screen.findByText(/Nie udało się wyznaczyć scramble’a: Błąd solvera/)).toBeInTheDocument();
        move("R'");
        move("F'");
        fireEvent.keyDown(document, {code: 'Enter'});
        expect(storeCubeResult).not.toHaveBeenCalled();
        await screen.findByText(/Wpisz go ręcznie przed zapisem/);
        fireEvent.change(screen.getByRole('textbox', {name: 'Scramble'}), {target: {value: 'F R'}});
        fireEvent.keyDown(document, {code: 'Enter'});
        await waitFor(() => expect(storeCubeResult).toHaveBeenCalledWith({variables: expect.objectContaining({scramble: 'F R'})}));
    });

    it('ignoruje wynik solvera po resecie próby', async () => {
        const {resolve} = await confirmCubeWithPendingSolver();
        fireEvent.keyDown(document, {code: 'KeyR'});
        await act(async () => {
            resolve('F R');
        });
        expect(screen.getByRole('textbox', {name: 'Scramble'})).toHaveValue('');
        expect(storeCubeResult).not.toHaveBeenCalled();
    });

    it('zachowuje wynik i scramble po błędzie zapisu oraz pozwala ponowić próbę', async () => {
        const events = new Subject<SmartCubeEvent>();
        (connectSmartCube as jest.Mock).mockResolvedValue({
            deviceName: 'GAN', events$: events, capabilities: {facelets: true},
            sendCommand: jest.fn(), disconnect: jest.fn(),
        });
        (deriveCubingScramble as jest.Mock).mockResolvedValue('F R');
        storeCubeResult.mockRejectedValueOnce(new Error('Błąd zapisu'));
        const move = await confirmMixedCube(events);
        await waitFor(() => expect(screen.getByRole('textbox', {name: 'Scramble'})).toHaveValue('F R'));
        move("R'");
        move("F'");
        fireEvent.keyDown(document, {code: 'Enter'});
        expect(await screen.findByText('Błąd zapisu')).toBeInTheDocument();
        expect(screen.getByRole('textbox', {name: 'Scramble'})).toHaveValue('F R');
        fireEvent.keyDown(document, {code: 'Enter'});
        await waitFor(() => expect(storeCubeResult).toHaveBeenCalledTimes(2));
        const recording = JSON.parse(storeCubeResult.mock.calls[0][0].variables.recording);
        expect(recording).toEqual(expect.objectContaining({version: 1, initialFacelets: expect.any(String)}));
        expect(recording.events.map((sample: any) => sample.event.move)).toEqual(["R'", "F'"]);
        expect(storeCubeResult.mock.calls[1][0].variables.recording).toBe(storeCubeResult.mock.calls[0][0].variables.recording);

    });
});


test('pokazuje błąd i możliwość ponowienia pobrania sesji', () => {
    const refetch = jest.fn();
    useQueryMock.mockReturnValue({error: new Error('Brak połączenia'), refetch});
    useMutationMock.mockReturnValue([jest.fn()]);
    render(<CubesMainPage/>);
    expect(screen.getByText('Brak połączenia')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', {name: 'Ponów'}));
    expect(refetch).toHaveBeenCalled();
});
