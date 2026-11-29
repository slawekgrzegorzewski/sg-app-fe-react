import {act, render, screen} from '@testing-library/react';
import {StopWatch} from './StopWatch';

describe('StopWatch', () => {
    afterEach(() => {
        jest.useRealTimers();
        jest.restoreAllMocks();
    });

    it('resumes from the stopped time and excludes the pause', () => {
        jest.useFakeTimers();
        jest.setSystemTime(1_000_000);
        const startTrigger = {current: (_elapsedTime?: number) => {}};
        const stopTrigger = {current: () => 0};

        render(
                <StopWatch
                    showControls={false}
                    startTrigger={startTrigger}
                    stopTrigger={stopTrigger}
                />);
        act(
                () => startTrigger.current());
        act(
                () => {
                    jest.setSystemTime(1_001_250);
                    expect(stopTrigger.current()).toBe(1_250);
                });
        expect(screen.getByRole('timer', {name: '00:01.250'})).toBeInTheDocument();

        jest.setSystemTime(1_006_250);
        act(
                () => startTrigger.current(1_250));
        expect(screen.getByRole('timer', {name: '00:01.250'})).toBeInTheDocument();
        act(
                () => {
                    jest.setSystemTime(1_006_750);
                    expect(stopTrigger.current()).toBe(1_750);
                });
        expect(screen.getByRole('timer', {name: '00:01.750'})).toBeInTheDocument();
    });

    it('counts inspection down and overtime up using whole seconds', () => {
        jest.useFakeTimers();
        jest.setSystemTime(1_000_000);
        let nextFrame: FrameRequestCallback = () => undefined;
        jest.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => {
            nextFrame = callback;
            return 1;
        });
        jest.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => undefined);

        const {rerender, unmount} = render(
            <StopWatch showControls={false} inspectionMode="countdown" inspectionAllowanceMillis={15_000} />
        );
        expect(screen.getByRole('timer', {name: '00:15.000'})).toBeInTheDocument();

        act(() => {
            jest.setSystemTime(1_004_250);
            nextFrame(0);
        });
        expect(screen.getByRole('timer', {name: '00:11.000'})).toBeInTheDocument();

        act(() => {
            jest.setSystemTime(1_020_000);
            nextFrame(0);
        });
        expect(screen.getByRole('timer', {name: '00:00.000'})).toBeInTheDocument();

        rerender(<StopWatch showControls={false} inspectionMode="overtime" inspectionAllowanceMillis={15_000} />);
        expect(screen.getByRole('timer', {name: '00:00.000'})).toBeInTheDocument();

        act(() => {
            jest.setSystemTime(1_022_750);
            nextFrame(0);
        });
        expect(screen.getByRole('timer', {name: '00:02.000'})).toBeInTheDocument();

        unmount();
    });
});
