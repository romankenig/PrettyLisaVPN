import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, type ApiClient, type DeviceResponse } from "../api/client";
import { createAuthenticationSession } from "../auth/session";
import { loadConfig } from "../config/config";
import type { InstallationId } from "../native/installationId";
import { ApplicationProvider } from "../state/application";
import * as http from "../native/http";
import { App } from "../ui/App";
import {
  createTestCredentialStorage,
  createTestSessionRestoration,
  createTestVpnConnection,
} from "./fakes";

const currentDevice: DeviceResponse = {
  id: "123e4567-e89b-42d3-a456-426614174001",
  installation_id: "123e4567-e89b-42d3-a456-426614174002",
  device_name: "Этот компьютер",
  platform: "WINDOWS",
  status: "ACTIVE",
  created_at: "2026-09-01T10:00:00Z",
  updated_at: "2026-09-01T10:00:00Z",
  revoked_at: null,
  is_current: true,
};

const otherDevice: DeviceResponse = {
  id: "123e4567-e89b-42d3-a456-426614174003",
  installation_id: "123e4567-e89b-42d3-a456-426614174004",
  device_name: "Pixel",
  platform: "ANDROID",
  status: "ACTIVE",
  created_at: "2026-09-02T10:00:00Z",
  updated_at: "2026-09-02T10:00:00Z",
  revoked_at: null,
  is_current: false,
};

function mockApi(): ApiClient {
  return {
    getHealth: vi.fn(),
    getVersion: vi.fn(),
    requestOtp: vi.fn(),
    demo: vi.fn(),
    verifyOtp: vi.fn(),
    refresh: vi.fn(),
    me: vi.fn(),
    logout: vi.fn(),
    listDevices: vi.fn().mockResolvedValue([currentDevice, otherDevice]),
    activateDevice: vi.fn(),
    revokeDevice: vi.fn().mockResolvedValue({
      status: "revoked",
      device: { ...otherDevice, status: "REVOKED" },
    }),
    listVpnCountries: vi.fn(),
  };
}

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
});

function renderDevices(
  api = mockApi(),
  vpnConnection = createTestVpnConnection(),
  limited = false,
) {
  const storage = createTestCredentialStorage();
  storage.delete = vi.fn(storage.delete);
  const session = createAuthenticationSession(storage);
  session.activateRestored({
    accessToken: "access-token",
    accessTokenExpiresIn: 900,
    sessionId: "123e4567-e89b-42d3-a456-426614174005",
    userId: "123e4567-e89b-42d3-a456-426614174006",
    plan: "FREE",
    profile: {
      id: "123e4567-e89b-42d3-a456-426614174006",
      email: "user@example.com",
      plan: "FREE",
      active_device_count: 2,
      device_limit_reached: limited,
    },
  });
  const result = render(
    <ApplicationProvider
      value={{
        config: loadConfig({}),
        api,
        desktop: { getVersion: async () => "0.1.0" },
        installationId: {
          getInstallationId: async () =>
            "123e4567-e89b-42d3-a456-426614174002" as InstallationId,
        },
        session,
        sessionRestoration: createTestSessionRestoration(),
        vpnConnection,
      }}
    >
      <MemoryRouter initialEntries={["/devices"]}>
        <App />
      </MemoryRouter>
    </ApplicationProvider>,
  );
  return { ...result, api, session, storage };
}

describe("Devices screen", () => {
  it("reports preferences from Settings without visiting Home", async () => {
    const reports: unknown[] = [];
    vi.spyOn(http, "createHttpTransport").mockReturnValue(
      async (input, init) => {
        if (new URL(String(input)).pathname === "/devices/preferences/sync") {
          reports.push(JSON.parse(String(init?.body)));
        }
        return Response.json({ pending: false });
      },
    );
    vi.useFakeTimers();
    const view = renderDevices();
    try {
      await vi.advanceTimersByTimeAsync(3000);
      expect(reports).toHaveLength(1);
      expect(reports[0]).toMatchObject({
        available: expect.arrayContaining(["wireguard"]),
        rules: { mode: expect.any(String) },
      });
      view.unmount();
      await vi.advanceTimersByTimeAsync(21000);
      expect(reports).toHaveLength(1);
    } finally {
      vi.useRealTimers();
      vi.restoreAllMocks();
    }
  });
  it("edits only the selected device, retaining both service lists and the revision", async () => {
    const service = {
      id: currentDevice.id,
      name: "Example",
      slug: "example",
      icon: "example",
      domains: ["example.org"],
    };
    const rules = {
      mode: "include",
      include: [service.id],
      exclude: [],
      automatic: false,
      methods: ["https_proxy"],
    };
    const posts: unknown[] = [];
    vi.spyOn(http, "createHttpTransport").mockReturnValue(
      async (input, init) => {
        const path = new URL(String(input)).pathname;
        if (path.endsWith("/services"))
          return Response.json({ services: [service] });
        if (path !== "/devices/" + otherDevice.id + "/preferences")
          throw Error("wrong target");
        if (init?.method === "POST") posts.push(JSON.parse(String(init.body)));
        return Response.json({
          revision: 7 + posts.length,
          available: ["https_proxy"],
          pending: !!posts.length,
          rules: posts.length
            ? { ...rules, mode: "exclude", exclude: [service.id] }
            : rules,
        });
      },
    );
    const { api } = renderDevices();
    fireEvent.click(await screen.findByRole("button", { name: "Pixel" }));
    expect(
      await screen.findByRole("checkbox", { name: "Example" }),
    ).toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "кроме выбранного" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Example" }));
    fireEvent.click(screen.getByRole("button", { name: "сохранить" }));
    await screen.findByText(/устройство ещё не применило/);
    expect(posts).toEqual([
      {
        revision: 7,
        rules: { ...rules, mode: "exclude", exclude: [service.id] },
      },
    ]);
    expect(api.revokeDevice).not.toHaveBeenCalled();
  });
  it("keeps pending sessions in the cabinet and unlocks after removing a device", async () => {
    const api = mockApi();
    let limited = true;
    vi.mocked(api.me).mockImplementation(async () => ({
      id: "123e4567-e89b-42d3-a456-426614174006",
      email: "user@example.com",
      plan: "FREE",
      active_device_count: 5,
      device_limit_reached: limited,
    }));
    vi.mocked(api.activateDevice).mockImplementation(async () => {
      if (limited) throw new ApiError("DEVICE_LIMIT");
      return currentDevice;
    });
    vi.mocked(api.listDevices).mockImplementation(async () => [
      { ...currentDevice, status: limited ? "PENDING" : "ACTIVE" },
      otherDevice,
    ]);
    vi.mocked(api.revokeDevice).mockImplementation(async () => {
      limited = false;
      return {
        status: "revoked",
        device: { ...otherDevice, status: "REVOKED" },
      };
    });
    const vpn = createTestVpnConnection();
    const { session } = renderDevices(api, vpn, true);
    expect(
      await screen.findByText("ожидает свободного места"),
    ).toBeInTheDocument();
    expect(screen.getByText("достигнут лимит устройств")).toBeInTheDocument();
    expect(api.listVpnCountries).not.toHaveBeenCalled();
    expect(screen.getByRole("link", { name: "о приложении" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    fireEvent.click(screen.getByRole("button", { name: "отозвать доступ" }));
    fireEvent.click(screen.getByRole("button", { name: "да, отозвать" }));
    await waitFor(() =>
      expect(session.current()?.profile?.device_limit_reached).toBe(false),
    );
    expect(
      screen.queryByText("достигнут лимит устройств"),
    ).not.toBeInTheDocument();
    expect(api.verifyOtp).not.toHaveBeenCalled();
  });
  it("loads device metadata and marks the current device", async () => {
    const { api } = renderDevices();

    expect(screen.getByRole("status")).toHaveTextContent(
      "загружаем устройства",
    );
    expect(await screen.findByText("Этот компьютер")).toBeInTheDocument();
    expect(screen.getByText("id: 426614174001")).toBeInTheDocument();
    expect(screen.getByText("Pixel")).toBeInTheDocument();
    expect(screen.getByText("id: 426614174003")).toBeInTheDocument();
    expect(screen.queryByText("Windows")).not.toBeInTheDocument();
    expect(screen.queryByText("Android")).not.toBeInTheDocument();
    expect(screen.getByText("текущее устройство")).toBeInTheDocument();
    expect(screen.getAllByText("активно")).toHaveLength(2);
    expect(
      screen.getByText(/не более 5 активных устройств/),
    ).toBeInTheDocument();
    expect(api.listDevices).toHaveBeenCalledWith(
      "access-token",
      expect.any(AbortSignal),
    );
    expect(
      screen.getAllByRole("button", { name: "отозвать доступ" }),
    ).toHaveLength(1);
  });

  it("distinguishes identical names and never treats updated_at as a login", async () => {
    const api = mockApi();
    vi.mocked(api.listDevices).mockResolvedValue([
      {
        ...currentDevice,
        device_name: "ноутбук",
        updated_at: "2026-10-16T19:20:00Z",
      },
      { ...otherDevice, device_name: "ноутбук", platform: "WINDOWS" },
    ]);
    const { container } = renderDevices(api);
    expect(await screen.findAllByText("ноутбук")).toHaveLength(2);
    expect(screen.getByText("id: 426614174001")).toBeInTheDocument();
    expect(screen.getByText("id: 426614174003")).toBeInTheDocument();
    expect(screen.getAllByText(/последний вход: нет данных/)).toHaveLength(2);
    const dates = Array.from(container.querySelectorAll("time")).map(
      (time) => time.dateTime,
    );
    expect(dates).toEqual([currentDevice.created_at, otherDevice.created_at]);
  });

  it("shows the backend login date separately from registration in local time", async () => {
    const api = mockApi();
    const lastLogin = "2026-10-17T09:30:00Z";
    vi.mocked(api.listDevices).mockResolvedValue([
      { ...currentDevice, last_login_at: lastLogin },
      { ...otherDevice, last_login_at: null },
    ]);
    const { container } = renderDevices(api);
    await screen.findByText("Pixel");
    const time = container.querySelector(`time[datetime="${lastLogin}"]`);
    expect(time).toHaveTextContent(
      new Intl.DateTimeFormat("ru-RU", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }).format(new Date(lastLogin)),
    );
    expect(screen.getAllByText(/последний вход: нет данных/)).toHaveLength(1);
  });

  it("expands colliding ID suffixes and identifies the device in confirmation", async () => {
    const api = mockApi();
    const collision = {
      ...otherDevice,
      id: "99999999-e89b-42d3-a456-426614174001",
    };
    vi.mocked(api.listDevices).mockResolvedValue([currentDevice, collision]);
    renderDevices(api);
    await screen.findByText("Pixel");
    expect(screen.getByText(`id: ${currentDevice.id}`)).toBeInTheDocument();
    expect(screen.getByText(`id: ${collision.id}`)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "отозвать доступ" }));
    expect(screen.getByRole("alertdialog")).toHaveTextContent(collision.id);
    expect(api.revokeDevice).not.toHaveBeenCalled();
  });

  it("requires confirmation, revokes another device, and refreshes the list", async () => {
    const api = mockApi();
    vi.mocked(api.listDevices)
      .mockResolvedValueOnce([currentDevice, otherDevice])
      .mockResolvedValueOnce([currentDevice]);
    renderDevices(api);
    await screen.findByText("Pixel");

    fireEvent.click(screen.getByRole("button", { name: "отозвать доступ" }));
    expect(api.revokeDevice).not.toHaveBeenCalled();
    expect(screen.getByRole("alertdialog")).toHaveTextContent(
      "все его активные сессии будут завершены",
    );

    fireEvent.click(screen.getByRole("button", { name: "да, отозвать" }));

    await waitFor(() =>
      expect(api.revokeDevice).toHaveBeenCalledWith(
        "access-token",
        otherDevice.id,
        expect.any(AbortSignal),
      ),
    );
    await waitFor(() => expect(api.listDevices).toHaveBeenCalledTimes(2));
    expect(
      await screen.findByText(/Доступ устройства «Pixel» отозван/),
    ).toBeInTheDocument();
    expect(screen.queryByText("Pixel")).not.toBeInTheDocument();
  });

  it("can cancel revocation without changing the device", async () => {
    const { api } = renderDevices();
    await screen.findByText("Pixel");
    fireEvent.click(screen.getByRole("button", { name: "отозвать доступ" }));
    fireEvent.click(screen.getByRole("button", { name: "отмена" }));

    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(api.revokeDevice).not.toHaveBeenCalled();
  });

  it("keeps the device and reports a revocation failure", async () => {
    const api = mockApi();
    vi.mocked(api.revokeDevice).mockRejectedValue(
      new ApiError("DEVICE_NOT_FOUND"),
    );
    renderDevices(api);
    await screen.findByText("Pixel");
    fireEvent.click(screen.getByRole("button", { name: "отозвать доступ" }));
    fireEvent.click(screen.getByRole("button", { name: "да, отозвать" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Устройство уже удалено или недоступно",
    );
    expect(screen.getByText("Pixel")).toBeInTheDocument();
    expect(api.listDevices).toHaveBeenCalledOnce();
  });

  it("shows load errors and retries", async () => {
    const api = mockApi();
    vi.mocked(api.listDevices)
      .mockRejectedValueOnce(new ApiError("SERVER_ERROR"))
      .mockResolvedValueOnce([currentDevice]);
    renderDevices(api);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Не удалось загрузить устройства",
    );
    fireEvent.click(screen.getByRole("button", { name: "повторить" }));

    expect(await screen.findByText("Этот компьютер")).toBeInTheDocument();
    expect(api.listDevices).toHaveBeenCalledTimes(2);
  });

  it("clears secure credentials after an unauthorized response", async () => {
    const api = mockApi();
    vi.mocked(api.listDevices).mockRejectedValue(new ApiError("AUTH_INVALID"));
    const { session, storage } = renderDevices(api);

    await waitFor(() => expect(storage.delete).toHaveBeenCalledOnce());
    expect(session.current()).toBeNull();
  });
});

it("hides revoked devices even when the server returns their history", async () => {
  const api = mockApi();
  vi.mocked(api.listDevices).mockResolvedValue([
    currentDevice,
    { ...otherDevice, status: "REVOKED" },
  ]);
  renderDevices(api);
  await screen.findByText(currentDevice.device_name);
  expect(screen.queryByText(otherDevice.device_name)).not.toBeInTheDocument();
  expect(screen.queryByText("отозвано")).not.toBeInTheDocument();
});

it("can cancel current-device sign-out without touching the tunnel or credentials", async () => {
  const vpn = { ...createTestVpnConnection(), disconnect: vi.fn() };
  const { api, session } = renderDevices(mockApi(), vpn);
  fireEvent.click(
    await screen.findByRole("button", { name: "выйти на этом устройстве" }),
  );
  expect(screen.getByRole("alertdialog")).toHaveTextContent("VPN отключится");
  fireEvent.click(screen.getByRole("button", { name: "отмена" }));
  expect(vpn.disconnect).not.toHaveBeenCalled();
  expect(api.revokeDevice).not.toHaveBeenCalled();
  expect(session.current()).not.toBeNull();
});

it("stops the tunnel before revoking this device, clears credentials and opens login", async () => {
  let finishStop!: () => void;
  const vpn = {
    ...createTestVpnConnection(),
    disconnect: vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finishStop = resolve;
        }),
    ),
  };
  const { api, session, storage } = renderDevices(mockApi(), vpn);
  fireEvent.click(
    await screen.findByRole("button", { name: "выйти на этом устройстве" }),
  );
  const confirm = screen.getByRole("button", { name: "да, выйти" });
  fireEvent.click(confirm);
  fireEvent.click(confirm);
  expect(vpn.disconnect).toHaveBeenCalledOnce();
  expect(api.revokeDevice).not.toHaveBeenCalled();
  expect(storage.delete).not.toHaveBeenCalled();
  finishStop();
  await screen.findByRole("heading", { name: "вход по email" });
  expect(api.revokeDevice).toHaveBeenCalledExactlyOnceWith(
    "access-token",
    currentDevice.id,
    expect.any(AbortSignal),
  );
  expect(api.logout).not.toHaveBeenCalled();
  expect(storage.delete).toHaveBeenCalledOnce();
  expect(session.current()).toBeNull();
});

it.each(["cleanup", "cleanup-auth", "network"])(
  "keeps sign-in and allows retry when current-device %s fails",
  async (failure) => {
    const vpn = {
      ...createTestVpnConnection(),
      disconnect: vi.fn().mockResolvedValue(undefined),
    };
    const api = mockApi();
    if (failure === "cleanup")
      vpn.disconnect.mockRejectedValue(new Error("CLEANUP_FAILED"));
    else if (failure === "cleanup-auth")
      vpn.disconnect.mockRejectedValue(new ApiError("AUTH_INVALID"));
    else
      vi.mocked(api.revokeDevice).mockRejectedValue(
        new ApiError("NETWORK_ERROR"),
      );
    const { session, storage } = renderDevices(api, vpn);
    fireEvent.click(
      await screen.findByRole("button", { name: "выйти на этом устройстве" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "да, выйти" }));
    expect(
      await screen.findByRole("alert", {}, { timeout: 4500 }),
    ).toHaveTextContent("Не удалось завершить сессию");
    expect(session.current()).not.toBeNull();
    expect(storage.delete).not.toHaveBeenCalled();
    if (failure.startsWith("cleanup"))
      expect(api.revokeDevice).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "да, выйти" })).toBeEnabled();
  },
);

it("recovers a temporary server failure while revoking the same other device", async () => {
  const api = mockApi();
  vi.mocked(api.revokeDevice).mockRejectedValueOnce(
    new ApiError("SERVER_ERROR"),
  );
  vi.mocked(api.listDevices)
    .mockResolvedValueOnce([currentDevice, otherDevice])
    .mockResolvedValue([currentDevice]);
  renderDevices(api);
  await screen.findByText("Pixel");
  fireEvent.click(screen.getByRole("button", { name: "отозвать доступ" }));
  fireEvent.click(screen.getByRole("button", { name: "да, отозвать" }));
  expect(
    await screen.findByText(
      /Доступ устройства «Pixel» отозван/,
      {},
      { timeout: 3000 },
    ),
  ).toBeInTheDocument();
  expect(api.revokeDevice).toHaveBeenCalledTimes(2);
  for (const call of vi.mocked(api.revokeDevice).mock.calls) {
    expect(call).toEqual([
      "access-token",
      otherDevice.id,
      expect.any(AbortSignal),
    ]);
  }
  expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  await waitFor(() =>
    expect(screen.queryByText("Pixel")).not.toBeInTheDocument(),
  );
});

it("clears this device after the server reports it was already revoked", async () => {
  const api = mockApi();
  vi.mocked(api.revokeDevice).mockRejectedValue(new ApiError("AUTH_INVALID"));
  const { session } = renderDevices(api);
  fireEvent.click(
    await screen.findByRole("button", { name: "выйти на этом устройстве" }),
  );
  fireEvent.click(screen.getByRole("button", { name: "да, выйти" }));
  await screen.findByRole("heading", { name: "вход по email" });
  expect(session.current()).toBeNull();
});
