import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import App from '../renderer/App';

describe('App', () => {
  beforeAll(() => {
    jest.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterAll(() => {
    jest.restoreAllMocks();
  });

  beforeEach(() => {
    window.electron = {
      capture: {
        getSources: jest.fn().mockResolvedValue([]),
        getOperatingSystem: jest.fn().mockResolvedValue('darwin'),
        setSource: jest.fn().mockResolvedValue(undefined),
        saveVideo: jest.fn().mockResolvedValue(null),
        getScreenPermissionStatus: jest.fn().mockResolvedValue('granted'),
        openScreenRecordingSettings: jest.fn().mockResolvedValue(undefined),
      },
    } as typeof window.electron;
  });

  it('should render', async () => {
    render(<App />);
    expect(await screen.findByText('Start Recording')).toBeInTheDocument();
    expect(await screen.findByText('Stop Recording')).toBeInTheDocument();
    expect(
      await screen.findByText('No screen sources available'),
    ).toBeInTheDocument();
  });
});
