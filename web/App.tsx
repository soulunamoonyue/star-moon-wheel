import { useCallback, useEffect, useState } from 'react';
import type {
  ProviderPublicView,
  RoomMeta,
  RoomSnapshotResponse,
} from '../shared/types';
import { api, type CatalogResponse } from './api';
import { ContentStudio } from './pages/ContentStudio';
import { GameTable } from './pages/GameTable';
import { Lobby } from './pages/Lobby';
import { MemoryGallery } from './pages/MemoryGallery';
import { ProviderSettings } from './pages/ProviderSettings';
import { SetupWizard } from './pages/SetupWizard';

type Page = 'lobby' | 'setup' | 'providers' | 'memories' | 'studio' | 'table';

export function App() {
  const [page, setPage] = useState<Page>('lobby');
  const [catalog, setCatalog] = useState<CatalogResponse | null>(null);
  const [providers, setProviders] = useState<ProviderPublicView[]>([]);
  const [games, setGames] = useState<RoomMeta[]>([]);
  const [activeRoom, setActiveRoom] = useState<RoomSnapshotResponse | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);

  const refreshAll = useCallback(async () => {
    try {
      const [cat, provRes, gameRes] = await Promise.all([
        api.getCatalog(),
        api.listProviders(),
        api.listGames(),
      ]);
      setCatalog(cat);
      setProviders(provRes.providers);
      setGames(gameRes.games);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  const handleOpenGame = async (gameId: string) => {
    const res = await api.getGame(gameId);
    setActiveRoom(res.room);
    setPage('table');
  };

  const handleDeleteGame = async (gameId: string) => {
    try {
      await api.deleteGame(gameId);
      setGames((prev) => prev.filter((g) => g.gameId !== gameId));
      await refreshAll();
    } catch (err) {
      alert(`删除对局失败：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  if (error) {
    return (
      <div className="page-shell">
        <div className="card" style={{ padding: 24, borderColor: 'var(--danger)' }}>
          <h3>连接星月转盘服务端失败</h3>
          <p style={{ color: 'var(--text-muted)' }}>{error}</p>
          <button className="btn btn-primary" onClick={() => void refreshAll()}>
            重试连接
          </button>
        </div>
      </div>
    );
  }

  if (!catalog) {
    return (
      <div className="page-shell" style={{ textAlign: 'center', paddingTop: 80 }}>
        🌙 正在加载星月转盘桌游台…
      </div>
    );
  }

  if (page === 'providers') {
    return (
      <ProviderSettings
        providers={providers}
        onRefresh={refreshAll}
        onBack={() => setPage('lobby')}
      />
    );
  }

  if (page === 'memories') {
    return (
      <MemoryGallery
        companionPresets={catalog.companionPresets}
        onBack={() => setPage('lobby')}
      />
    );
  }

  if (page === 'studio') {
    return (
      <ContentStudio
        catalog={catalog}
        onCatalogChanged={refreshAll}
        onBack={() => setPage('lobby')}
      />
    );
  }

  if (page === 'setup') {
    return (
      <SetupWizard
        catalog={catalog}
        providers={providers}
        onBack={() => setPage('lobby')}
        onCreated={(room) => {
          setActiveRoom(room);
          void refreshAll();
          setPage('table');
        }}
      />
    );
  }

  if (page === 'table' && activeRoom) {
    return (
      <GameTable
        initialRoom={activeRoom}
        catalog={catalog}
        onBackToLobby={() => {
          void refreshAll();
          setPage('lobby');
        }}
      />
    );
  }

  return (
    <Lobby
      games={games}
      onNewGame={() => setPage('setup')}
      onOpenProviders={() => setPage('providers')}
      onOpenMemories={() => setPage('memories')}
      onOpenStudio={() => setPage('studio')}
      onOpenGame={(id) => void handleOpenGame(id)}
      onDeleteGame={(id) => handleDeleteGame(id)}
    />
  );
}
