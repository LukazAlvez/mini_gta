import type { CharacterDef, PropDef, VehicleDef, WeaponDef } from "./types";

import revolver from "../../content/weapons/revolver.json";
import garrucha from "../../content/weapons/garrucha.json";
import cartucheira from "../../content/weapons/cartucheira.json";
import pistola9mm from "../../content/weapons/pistola9mm.json";
import submetralhadora from "../../content/weapons/submetralhadora.json";
import facao from "../../content/weapons/facao.json";
import molotov from "../../content/weapons/molotov.json";
import faca from "../../content/weapons/faca.json";
import katana from "../../content/weapons/katana.json";
import motosserra from "../../content/weapons/motosserra.json";
import ak47 from "../../content/weapons/ak47.json";
import carabina from "../../content/weapons/carabina.json";
import sniper from "../../content/weapons/sniper.json";
import metralhadora from "../../content/weapons/metralhadora.json";
import rpg from "../../content/weapons/rpg.json";
import escopetaTatica from "../../content/weapons/escopeta_tatica.json";
import silenciada from "../../content/weapons/silenciada.json";
import magnum from "../../content/weapons/magnum.json";
import scar from "../../content/weapons/scar.json";
import taco from "../../content/weapons/taco.json";
import uninho from "../../content/vehicles/uninho.json";
import golzinho from "../../content/vehicles/golzinho.json";
import fuskinha from "../../content/vehicles/fuskinha.json";
import chevettao from "../../content/vehicles/chevettao.json";
import opala from "../../content/vehicles/opala.json";
import skyline from "../../content/vehicles/skyline.json";
import gt86 from "../../content/vehicles/gt86.json";
import moto from "../../content/vehicles/moto.json";
import viatura from "../../content/vehicles/viatura.json";
import kombi from "../../content/vehicles/kombi.json";
import caminhonete from "../../content/vehicles/caminhonete.json";
import caminhao from "../../content/vehicles/caminhao.json";
import carreta from "../../content/vehicles/carreta.json";
import trator from "../../content/vehicles/trator.json";
import guincho from "../../content/vehicles/guincho.json";
import empilhadeira from "../../content/vehicles/empilhadeira.json";
import lancha from "../../content/vehicles/lancha.json";
import player from "../../content/characters/player.json";

/**
 * Registro central de conteúdo. Plugins podem chamar `register*` para adicionar
 * armas, veículos, personagens e objetos sem tocar no núcleo do jogo.
 */
export class ContentRegistry {
  readonly weapons = new Map<string, WeaponDef>();
  readonly vehicles = new Map<string, VehicleDef>();
  readonly characters = new Map<string, CharacterDef>();
  readonly props = new Map<string, PropDef>();

  registerWeapon(d: WeaponDef) { this.weapons.set(d.id, d); }
  registerVehicle(d: VehicleDef) { this.vehicles.set(d.id, d); }
  registerCharacter(d: CharacterDef) { this.characters.set(d.id, d); }
  registerProp(d: PropDef) { this.props.set(d.id, d); }

  weapon(id: string): WeaponDef {
    const d = this.weapons.get(id);
    if (!d) throw new Error(`Arma desconhecida: ${id}`);
    return d;
  }
  vehicle(id: string): VehicleDef {
    const d = this.vehicles.get(id);
    if (!d) throw new Error(`Veículo desconhecido: ${id}`);
    return d;
  }
  character(id: string): CharacterDef {
    const d = this.characters.get(id);
    if (!d) throw new Error(`Personagem desconhecido: ${id}`);
    return d;
  }
}

export function createDefaultContent(): ContentRegistry {
  const c = new ContentRegistry();
  [
    revolver,
    garrucha,
    cartucheira,
    pistola9mm,
    submetralhadora,
    facao,
    molotov,
    faca,
    katana,
    motosserra,
    ak47,
    carabina,
    sniper,
    metralhadora,
    rpg,
    escopetaTatica,
    silenciada,
    magnum,
    scar,
    taco,
  ].forEach((w) =>
    c.registerWeapon(w as WeaponDef),
  );
  [uninho, golzinho, fuskinha, chevettao, opala, skyline, gt86, moto, viatura, kombi, caminhonete, caminhao, carreta, trator, guincho, empilhadeira, lancha].forEach((v) =>
    c.registerVehicle(v as VehicleDef),
  );
  c.registerCharacter(player as CharacterDef);
  return c;
}
