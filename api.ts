import { supabase } from './supabase';
import type { Player, Property, Transaction } from './types';

function mapError(msg: string): string {
  if (!msg) return 'Xatolik yuz berdi, qayta urinib koring';
  if (msg.includes('duplicate key')) return 'Bu nom band, boshqasini tanlang';
  if (msg.includes('permission') || msg.includes('JWT') || msg.includes('row-level'))
    return 'Xatolik yuz berdi, qayta urinib koring';
  return msg;
}

async function rpcPlayer(fn: string, args: Record<string, unknown>): Promise<Player> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(mapError(error.message));
  if (!data) throw new Error('Xatolik yuz berdi, qayta urinib koring');
  return data as Player;
}

async function rpcVoid(fn: string, args: Record<string, unknown>): Promise<void> {
  const { error } = await supabase.rpc(fn, args);
  if (error) throw new Error(mapError(error.message));
}

export const api = {
  async fetchPlayers(): Promise<Player[]> {
    const { data, error } = await supabase.from('players').select('*');
    if (error) throw new Error(mapError(error.message));
    return (data ?? []) as Player[];
  },

  async fetchProperties(): Promise<Property[]> {
    const { data, error } = await supabase
      .from('properties')
      .select('*')
      .order('grid_x')
      .order('grid_y');
    if (error) throw new Error(mapError(error.message));
    return (data ?? []) as Property[];
  },

  async fetchTransactions(playerId: string): Promise<Transaction[]> {
    const { data, error } = await supabase
      .from('transactions')
      .select('*')
      .eq('player_id', playerId)
      .order('created_at', { ascending: false })
      .limit(30);
    if (error) throw new Error(mapError(error.message));
    return (data ?? []) as Transaction[];
  },

  async getPlayer(id: string): Promise<Player | null> {
    const { data, error } = await supabase.from('players').select('*').eq('id', id).maybeSingle();
    if (error) throw new Error(mapError(error.message));
    return (data as Player) ?? null;
  },

  createPlayer: (username: string, referral: string | null) =>
    rpcPlayer('create_player', { p_username: username, p_referral_code: referral }),

  purchase: (playerId: string, propertyId: string) =>
    rpcPlayer('purchase_property', { p_player_id: playerId, p_property_id: propertyId }),

  upgrade: (playerId: string, propertyId: string) =>
    rpcPlayer('upgrade_property', { p_player_id: playerId, p_property_id: propertyId }),

  collectIncome: (playerId: string) => rpcPlayer('collect_income', { p_player_id: playerId }),

  claimTask: (playerId: string, taskKey: string) =>
    rpcPlayer('claim_task', { p_player_id: playerId, p_task_key: taskKey }),

  claimMinigame: (playerId: string, score: number) =>
    rpcPlayer('claim_minigame', { p_player_id: playerId, p_score: score }),

  setPropertyName: (playerId: string, propertyId: string, name: string) =>
    rpcVoid('set_property_name', { p_player_id: playerId, p_property_id: propertyId, p_name: name }),

  renamePlayer: (playerId: string, name: string) =>
    rpcVoid('rename_player', { p_player_id: playerId, p_name: name }),
};
